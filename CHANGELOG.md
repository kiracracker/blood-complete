# Changelog

## 4.0.1 - Visual walkthrough

- Add a new cover and an 18-second animated guide to creating a project, running a related test and fixing a failing assertion.
- Keep both walkthroughs online so the videos add no weight to the extension package.

## 4.0.0 - Start a Blood project in VS Code

- Open Welcome to create a project from three templates, explore the library or try the playground.
- Choose, check or install a compiler from a verified release archive.
- Import a simple C header directly from Explorer and review the generated declarations.
- Complete calls across open sibling files and jump to their declarations.
- Format indentation with the editor and qualify common standard library calls through Quick Fix.

## 3.3.0 — C bindings, linker diagnostics and related tests

- Generate an editable Blood draft from selected C declarations, with a list of skipped cases.
- Check extern strings and native aliases as you type. Jump to an open C binding by symbol.
- Locate linker errors on open declarations and suggest documented Windows libraries for recognized imports.
- Inspect callers and callees. Run related tests through inline actions and see their latest results and elapsed times.
- Add a quiet Lint command, breakpoint declarations and automatic compiler discovery in standard user folders.

## 3.2.0 — Navigation, hints and testing

- Find references in the active file, with workspace results when available from the Blood server.
- Rename scoped local bindings or use a compatible language server for project edits.
- Show inferred types and parameter labels for recognized calls, including external services.
- Discover named Blood tests in Test Explorer. Run selections, cancel runs and inspect failed output.
- Inspect a separate log of unsuccessful processes and recover from language server exits with bounded retries.
- Preserve the quiet editor Run and Test commands introduced in 3.1.

## 3.1.0 — Quiet commands and compiler problems

- Run commands directly in reusable Blood terminals without VS Code task signals. Strip bells from standard output and errors. Display exit codes and durations.
- Show located compiler warnings, failures and traps in Problems. Clear outdated markers on edits and reruns.
- Add Stop, Show Command History and Clear Compiler Problems. Keep language server diagnostics separate.
- Support basic line input through pipes. For raw TTY or hidden input use a regular shell.

## 3.0.1 — Blood Complete 3

- Run, build, check and test a project from VS Code. Launch an existing executable when you want to skip compilation.
- Connect to the local Blood language server for hover, definitions, workspace search, Outline and folding. Keep editing offline if the server is unavailable.
- Read function documentation and generated call examples in hover and completion details.
- Complete external service methods from declarations in the current file and inspect the native C symbol.
- Recognize Blood files by their official icon, with an optional command for Material Icon Theme.

[Source and releases](https://github.com/kiracracker/blood-complete/releases)
