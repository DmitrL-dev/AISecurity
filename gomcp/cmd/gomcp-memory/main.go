// Command gomcp-memory is a small MCP server that gives a coding agent notes
// that survive between sessions.
//
// It uses the same SQLite fact store as cmd/gomcp and nothing else from it:
// five tools, one database file, no listening ports, no outgoing requests and
// no background jobs.
package main

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"runtime"
	"strings"

	"github.com/mark3labs/mcp-go/server"
)

// Set by the release build with -ldflags "-X main.version=... -X main.commit=...".
var (
	version = "dev"
	commit  = "unknown"
)

const usage = `gomcp-memory: notes that survive between sessions of your coding agent.

Your agent starts this program itself. Connect it once:

  claude mcp add --scope user memory -- /path/to/gomcp-memory
  codex mcp add memory -- /path/to/gomcp-memory

Commands for you:

  gomcp-memory list [-all] [-json]   show what is remembered
  gomcp-memory forget [-yes] <id>    delete one memory
  gomcp-memory version               show the version

Flags for every command, and for the server itself:

  -dir <path>      where the database is kept (default ~/.gomcp-memory,
                   or GOMCP_MEMORY_DIR)
  -project <name>  use this project name instead of the current folder
`

func main() {
	if err := run(os.Args[1:], os.Stdin, os.Stdout); err != nil {
		fmt.Fprintln(os.Stderr, "gomcp-memory:", err)
		os.Exit(1)
	}
}

func run(args []string, stdin io.Reader, stdout io.Writer) error {
	command := "serve"
	if len(args) > 0 && !strings.HasPrefix(args[0], "-") {
		command, args = args[0], args[1:]
	}

	flags := flag.NewFlagSet("gomcp-memory", flag.ContinueOnError)
	flags.SetOutput(io.Discard)
	dir := flags.String("dir", os.Getenv("GOMCP_MEMORY_DIR"), "")
	projectName := flags.String("project", os.Getenv("GOMCP_MEMORY_PROJECT"), "")
	var all, asJSON, yes, showVersion bool
	switch command {
	case "serve":
		flags.BoolVar(&showVersion, "version", false, "")
	case "list":
		flags.BoolVar(&all, "all", false, "")
		flags.BoolVar(&asJSON, "json", false, "")
	case "forget":
		flags.BoolVar(&yes, "yes", false, "")
	case "version":
	case "help":
		fmt.Fprint(stdout, usage)
		return nil
	default:
		return fmt.Errorf("unknown command %q, see: gomcp-memory help", command)
	}
	if err := flags.Parse(args); err != nil {
		if errors.Is(err, flag.ErrHelp) {
			fmt.Fprint(stdout, usage)
			return nil
		}
		return fmt.Errorf("%w, see: gomcp-memory help", err)
	}
	if command != "forget" && flags.NArg() > 0 {
		return fmt.Errorf("unexpected argument %q, see: gomcp-memory help", flags.Arg(0))
	}
	if command == "version" || showVersion {
		fmt.Fprintf(stdout, "gomcp-memory %s (%s, %s/%s, %s)\n",
			version, commit, runtime.GOOS, runtime.GOARCH, runtime.Version())
		return nil
	}
	if command == "serve" && isTerminal(stdin) {
		fmt.Fprint(stdout, usage)
		return nil
	}

	where, err := findProject(*projectName)
	if err != nil {
		return err
	}
	base := *dir
	if base == "" {
		home, err := os.UserHomeDir()
		if err != nil {
			return fmt.Errorf("cannot find your home folder, pass -dir: %w", err)
		}
		base = filepath.Join(home, ".gomcp-memory")
	}
	notes, err := openNotes(base, where)
	if err != nil {
		return err
	}
	defer notes.Close()
	ctx := context.Background()

	switch command {
	case "list":
		return printList(ctx, stdout, notes, all, asJSON)
	case "forget":
		if flags.NArg() != 1 {
			return errors.New("give exactly one id, see: gomcp-memory list")
		}
		return forgetFromTerminal(ctx, stdin, stdout, notes, flags.Arg(0), yes)
	}

	srv, err := newServer(ctx, notes)
	if err != nil {
		return err
	}
	if err := server.ServeStdio(srv); err != nil && !errors.Is(err, io.EOF) && !errors.Is(err, context.Canceled) {
		return err
	}
	return nil
}

func isTerminal(r io.Reader) bool {
	file, ok := r.(*os.File)
	if !ok {
		return false
	}
	info, err := file.Stat()
	return err == nil && info.Mode()&os.ModeCharDevice != 0
}

func printList(ctx context.Context, out io.Writer, notes *notebook, all, asJSON bool) error {
	list, err := notes.List(ctx, "")
	if all {
		list, err = notes.ListEveryProject(ctx)
	}
	if err != nil {
		return err
	}
	if asJSON {
		encoder := json.NewEncoder(out)
		encoder.SetIndent("", "  ")
		encoder.SetEscapeHTML(false)
		return encoder.Encode(list)
	}
	fmt.Fprintf(out, "Database: %s\n", notes.path)
	if len(list) == 0 {
		fmt.Fprintln(out, "Nothing is remembered here yet.")
		return nil
	}
	fmt.Fprintf(out, "%s\n\n%s", countMemories(len(list)), formatNotes(list))
	return nil
}

func forgetFromTerminal(ctx context.Context, in io.Reader, out io.Writer, notes *notebook, id string, yes bool) error {
	found, err := notes.Find(ctx, id)
	if err != nil {
		return err
	}
	fmt.Fprint(out, formatNotes([]note{found}))
	if !yes {
		fmt.Fprint(out, "Delete it for good? [y/N] ")
		answer, _ := bufio.NewReader(in).ReadString('\n')
		if a := strings.ToLower(strings.TrimSpace(answer)); a != "y" && a != "yes" {
			fmt.Fprintln(out, "Kept.")
			return nil
		}
	}
	if err := notes.Forget(ctx, id); err != nil {
		return err
	}
	fmt.Fprintln(out, "Deleted.")
	return nil
}
