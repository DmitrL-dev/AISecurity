package main

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/syntrex/gomcp/internal/domain/memory"
	"github.com/syntrex/gomcp/internal/domain/scope"
	"github.com/syntrex/gomcp/internal/infrastructure/sqlite"
)

const (
	everywhereID = scope.DefaultProjectID

	maxNoteBytes  = 4000
	maxTopicRunes = 60

	// Levels of the shared fact store. Level 0 is what a new session starts with.
	levelAlways   = memory.LevelProject
	levelOnDemand = memory.LevelDomain
)

// note is one memory as people and agents see it.
type note struct {
	ID      string `json:"id"`
	Text    string `json:"text"`
	Topic   string `json:"topic,omitempty"`
	Project string `json:"project,omitempty"` // empty: applies to every project
	Always  bool   `json:"always,omitempty"`
	Source  string `json:"source"`
	Saved   string `json:"saved"`

	when time.Time
}

type notebook struct {
	path  string
	db    *sqlite.DB
	facts *sqlite.FactRepo
	here  project
}

func openNotes(dir string, here project) (*notebook, error) {
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return nil, fmt.Errorf("create the memory folder: %w", err)
	}
	path := filepath.Join(dir, "memory.db")
	// Create the file first: SQLite would make it readable by other users, and
	// its journal files copy the permissions they find here.
	file, err := os.OpenFile(path, os.O_CREATE|os.O_RDWR, 0o600)
	if err != nil {
		return nil, fmt.Errorf("open the memory file: %w", err)
	}
	file.Close()

	// Two agents may start at the same moment and both try to prepare the file.
	var lastErr error
	for attempt := 0; attempt < 20; attempt++ {
		if attempt > 0 {
			time.Sleep(time.Duration(50+attempt*20) * time.Millisecond)
		}
		db, err := sqlite.Open(path)
		if err != nil {
			lastErr = err
		} else {
			facts, err := sqlite.NewFactRepo(db)
			if err == nil {
				return &notebook{path: path, db: db, facts: facts, here: here}, nil
			}
			db.Close()
			lastErr = err
		}
		if !isBusy(lastErr) {
			break
		}
	}
	return nil, fmt.Errorf("open %s: %w", path, lastErr)
}

func isBusy(err error) bool {
	text := strings.ToLower(err.Error())
	return strings.Contains(text, "locked") || strings.Contains(text, "busy")
}

func (n *notebook) Close() error { return n.db.Close() }

func inProject(ctx context.Context, id string) context.Context {
	return scope.WithScope(ctx, scope.New(scope.DefaultTenantID, id))
}

// scopes lists the places visible from here, the nearest first.
func (n *notebook) scopes() []string {
	if n.here.ID == "" {
		return []string{everywhereID}
	}
	return []string{n.here.ID, everywhereID}
}

type newNote struct {
	Text       string
	Topic      string
	Source     string
	Always     bool
	Everywhere bool
}

func (n *notebook) Remember(ctx context.Context, in newNote) (note, error) {
	text, topic, err := checkNote(in.Text, in.Topic)
	if err != nil {
		return note{}, err
	}
	origin := originFrom(in.Source)
	if in.Always && origin != memory.OriginUser {
		return note{}, errAlwaysNeedsUser
	}
	level := levelOnDemand
	if in.Always {
		level = levelAlways
	}
	where := n.here.ID
	if in.Everywhere || where == "" {
		where = everywhereID
	}
	fact := memory.NewFact(text, level, topic, "")
	fact.Source = "gomcp-memory"
	fact.Origin = origin
	if err := n.facts.Add(inProject(ctx, where), fact); err != nil {
		return note{}, fmt.Errorf("save the memory: %w", err)
	}
	return n.Find(ctx, fact.ID)
}

var errAlwaysNeedsUser = errors.New(`only something the person asked for can be loaded into every session: ` +
	`save it without "always", or ask them first and then use source "user"`)

// Update replaces the text. The source is stated again because new text may
// come from somewhere else than the old one did.
func (n *notebook) Update(ctx context.Context, id, text, source string) (note, error) {
	fact, where, err := n.find(ctx, id)
	if err != nil {
		return note{}, err
	}
	if text, _, err = checkNote(text, fact.Domain); err != nil {
		return note{}, err
	}
	origin := originFrom(source)
	if fact.Level == levelAlways && origin != memory.OriginUser {
		return note{}, errAlwaysNeedsUser
	}
	fact.Content = text
	fact.Origin = origin
	fact.Embedding = nil
	fact.ValidFrom = time.Now()
	if err := n.facts.Update(inProject(ctx, where), fact); err != nil {
		return note{}, fmt.Errorf("change the memory: %w", err)
	}
	return n.Find(ctx, id)
}

func (n *notebook) Forget(ctx context.Context, id string) error {
	_, where, err := n.find(ctx, id)
	if err != nil {
		return err
	}
	if err := n.facts.Delete(inProject(ctx, where), id); err != nil {
		return fmt.Errorf("delete the memory: %w", err)
	}
	return nil
}

func (n *notebook) Find(ctx context.Context, id string) (note, error) {
	fact, where, err := n.find(ctx, id)
	if err != nil {
		return note{}, err
	}
	return n.toNote(fact, where), nil
}

func (n *notebook) find(ctx context.Context, id string) (*memory.Fact, string, error) {
	for _, where := range n.scopes() {
		fact, err := n.facts.Get(inProject(ctx, where), id)
		if err == nil && isNote(fact) {
			return fact, where, nil
		}
	}
	return nil, "", fmt.Errorf("no memory with id %q in this project", id)
}

// Recall returns the best matches, taking turns between this project and the
// memories that apply everywhere so that neither hides the other.
func (n *notebook) Recall(ctx context.Context, query string, limit int) ([]note, error) {
	var ranked [][]note
	for _, where := range n.scopes() {
		all, err := n.listScope(ctx, where)
		if err != nil {
			return nil, err
		}
		byID := make(map[string]note, len(all))
		for _, item := range all {
			byID[item.ID] = item
		}
		found, err := n.facts.Search(inProject(ctx, where), query, len(all)+1)
		if err != nil {
			return nil, fmt.Errorf("search: %w", err)
		}
		var hits []note
		for _, fact := range found {
			if item, ok := byID[fact.ID]; ok {
				hits = append(hits, item)
				delete(byID, fact.ID)
			}
		}
		// The text search does not look at topics.
		words := strings.Fields(strings.ToLower(query))
		for _, item := range all {
			if _, left := byID[item.ID]; left && topicMatches(item.Topic, words) {
				hits = append(hits, item)
			}
		}
		ranked = append(ranked, hits)
	}
	result := []note{}
	for i := 0; len(result) < limit; i++ {
		added := false
		for _, hits := range ranked {
			if i < len(hits) && len(result) < limit {
				result = append(result, hits[i])
				added = true
			}
		}
		if !added {
			break
		}
	}
	return result, nil
}

func topicMatches(topic string, words []string) bool {
	topic = strings.ToLower(topic)
	for _, word := range words {
		if len(word) >= 3 && strings.Contains(topic, word) {
			return true
		}
	}
	return false
}

// List returns the memories visible from this project, the newest first.
func (n *notebook) List(ctx context.Context, topic string) ([]note, error) {
	return n.list(ctx, n.scopes(), topic)
}

func (n *notebook) ListEveryProject(ctx context.Context) ([]note, error) {
	rows, err := n.db.SqlDB().QueryContext(ctx,
		`SELECT DISTINCT project_id FROM hierarchical_facts WHERE tenant_id = ?`, scope.DefaultTenantID)
	if err != nil {
		return nil, fmt.Errorf("list projects: %w", err)
	}
	var ids []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			rows.Close()
			return nil, err
		}
		ids = append(ids, id)
	}
	err = rows.Err()
	rows.Close() // the store has one connection, the next query needs it
	if err != nil {
		return nil, err
	}
	return n.list(ctx, ids, "")
}

func (n *notebook) list(ctx context.Context, where []string, topic string) ([]note, error) {
	result := []note{}
	for _, id := range where {
		items, err := n.listScope(ctx, id)
		if err != nil {
			return nil, err
		}
		for _, item := range items {
			if topic == "" || strings.EqualFold(item.Topic, strings.TrimSpace(topic)) {
				result = append(result, item)
			}
		}
	}
	sort.SliceStable(result, func(i, j int) bool { return result[i].when.After(result[j].when) })
	return result, nil
}

func (n *notebook) listScope(ctx context.Context, where string) ([]note, error) {
	var result []note
	for level := 0; ; level++ {
		parsed, ok := memory.HierLevelFromInt(level)
		if !ok {
			break
		}
		facts, err := n.facts.ListByLevel(inProject(ctx, where), parsed)
		if err != nil {
			return nil, fmt.Errorf("list: %w", err)
		}
		for _, fact := range facts {
			if isNote(fact) {
				result = append(result, n.toNote(fact, where))
			}
		}
	}
	sort.SliceStable(result, func(i, j int) bool { return result[i].when.After(result[j].when) })
	return result, nil
}

func isNote(fact *memory.Fact) bool {
	return fact != nil && !fact.IsGene && !fact.IsStale && !fact.IsArchived && fact.SessionID == ""
}

func (n *notebook) toNote(fact *memory.Fact, where string) note {
	item := note{
		ID: fact.ID, Text: fact.Content, Topic: fact.Domain,
		Always: fact.Level == levelAlways, Source: sourceFrom(fact.Origin),
		Saved: fact.ValidFrom.Local().Format("2006-01-02"), when: fact.ValidFrom,
	}
	switch where {
	case everywhereID:
	case n.here.ID:
		item.Project = n.here.Name
	default:
		item.Project = where
	}
	return item
}

func checkNote(text, topic string) (string, string, error) {
	text = strings.TrimSpace(text)
	// The dot separates the fields of a printed header, see formatNotes.
	topic = strings.Join(strings.Fields(strings.ReplaceAll(topic, "·", " ")), " ")
	switch {
	case text == "":
		return "", "", errors.New("the text is empty")
	case !utf8.ValidString(text) || !utf8.ValidString(topic):
		return "", "", errors.New("the text is not valid UTF-8")
	case len(text) > maxNoteBytes:
		return "", "", fmt.Errorf("the text takes %d bytes, the limit is %d: save the conclusion and a link to the file with the details",
			len(text), maxNoteBytes)
	case utf8.RuneCountInString(topic) > maxTopicRunes:
		return "", "", fmt.Errorf("the topic is longer than %d characters", maxTopicRunes)
	}
	if kind := secretIn(text + "\n" + topic); kind != "" {
		return "", "", fmt.Errorf("not saved: this looks like %s. Save where the secret is kept, not the secret itself", kind)
	}
	return text, topic, nil
}

const (
	sourceUser     = "user"
	sourceAgent    = "agent"
	sourceExternal = "external"
)

// originFrom maps anything unknown to the least trusted value.
func originFrom(source string) memory.Origin {
	switch source {
	case sourceUser:
		return memory.OriginUser
	case sourceAgent:
		return memory.OriginDerived
	default:
		return memory.OriginExternal
	}
}

func sourceFrom(origin memory.Origin) string {
	switch origin {
	case memory.OriginUser:
		return sourceUser
	case memory.OriginDerived:
		return sourceAgent
	default:
		return sourceExternal
	}
}
