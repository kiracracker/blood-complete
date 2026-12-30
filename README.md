<p align="center"><img src="https://raw.githubusercontent.com/kiracracker/blood-complete/main/icon.png" width="112" alt="Blood Complete logo"></p>

# Blood Complete for VS Code

Get syntax colors, local navigation and offline suggestions in VS Code for Blood 0.0.27. The extension includes a standard library index with 8,894 symbols and 18 editable snippets.

![Animated walkthrough of Open Playground, write_out, player.label() and Go to Definition](https://raw.githubusercontent.com/kiracracker/blood-complete/main/demo.gif)

[Download the 18-second walkthrough (MP4)](https://github.com/kiracracker/blood-complete/raw/refs/heads/main/blood-complete-demo.mp4) · Animated example with on-screen instructions.

## Install

Install [Blood Complete from the VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=kiracracker.blood-complete) or download the VSIX from [GitHub Releases](https://github.com/kiracracker/blood-complete/releases). If you installed a previous build under the local-blood-tools publisher, disable that copy first to prevent duplicate suggestions. You can keep the separate LegacyCodeHQ language extension.

## Try it

1. If you downloaded the VSIX, run **Extensions: Install from VSIX...** in the Command Palette and select the file.
2. Run **Developer: Reload Window** and then **Blood Complete: Open Playground**. This creates an unsaved sample in a new tab.
3. Type `player.` inside `main`. Choose `label` to insert a method call. Use F12 on the name to jump to its definition.
4. Start a new line, type `write_ou` and choose `write_out`. The extension inserts the full path and selects the argument. Replace it with `player.label()`, press Tab, then type `?` to propagate an I/O failure.

```blood
pub fn main() needs { std.sys.Stdio } fails { std.sys.IoError } {
    let player = Player { name: "Ada", score: 42 }
    std.sys.Stdio.write_out(player.label())?
}
```

## Editing

| Action | How to use it |
| --- | --- |
| Complete a path | Type `std.`, `std.sys.Stdio.`, `Vec.` or press Ctrl+Space. |
| Complete by short name | Type at least three letters of a common function such as `read_text` or `write_out`. |
| Follow a chain | Try `player.name.trim().` in the playground. |
| See a signature | Type an opening parenthesis or press Ctrl+Shift+Space. Tab moves between placeholders. |
| See a declaration | Hover over a local or library name. Use F12 for a declaration in the current file. |
| Highlight uses | Place the caret on a supported name to see reads and writes in its scope. |
| Explore a file | Use Outline or Ctrl+Shift+O to jump to types, fields, functions or tests. |
| Explore the library | Run **Blood Complete: Search Standard Library**. Select an entry to insert the full path into your selection. |

## Colors

The default **Vivid** setting adds separate colors for functions, types, services, effects, parameters, fields, namespaces, constants and control flow. It follows light and dark mode, leaves high contrast to the theme, and applies only to Blood editors. The underlying TextMate grammar covers comments, raw and interpolated strings, numeric literals, operators and keywords.

To keep only native theme colors, set **Blood Complete › Highlighting** to **theme**. Other switches control local functions, receiver methods, standard library shortcuts, argument insertion and occurrence highlights.

## Templates

| Prefix | Result | Prefix | Result |
| --- | --- | --- | --- |
| `bmain` | Main with standard output | `bfn` | Typed function |
| `bout` | Standard output | `berr` | Standard error |
| `bread` | Read UTF-8 text | `btrim` | Trim text |
| `bstruct` | Struct | `benum` | Enum |
| `bvec` | Vector | `bpush` | Push a value |
| `bmap` | Map | `bconst` | Typed constant |
| `boption` | Match Option | `bresult` | Match Result |
| `bfor` | Range loop | `bif` | Conditional expression |
| `btest` | Test and assertion | `bjson` | Encode JSON |

## Compatibility

Everything runs locally. The installed extension never runs the compiler, edits settings or sends code over the network. Keep the original Blood extension for compiler diagnostics, cross-file navigation, testing and debugging. If two providers suggest the same functions, switch off **Blood Complete › Local Functions**.

The analyzer works in the current file. For explicitly typed vectors and common constructors, it filters out methods that require a different element type. It recognizes common declarations, typed values, constructors, several kinds of chained calls and simple scopes. Complex generics, destructuring, closures, nested interpolations and malformed code can lead to missing or extra suggestions. The index targets Blood 0.0.27. Argument insertion leaves error handling to you. For files larger than 220,000 UTF-16 units, the extension limits completions to nearby code and skips the extra color and navigation pass. Native syntax coloring still applies.

## Build and test

The source archive includes the generated catalog. Node.js 20+ and Python 3 can run the core tests and package the extension without additional dependencies.

```sh
node --test core.test.js adapter.test.js model.test.js
python package.py
```

Run `node check-examples.js /path/to/blood` for the snippet and playground checks. The optional `node check-grammar.js` integration test uses `vscode-textmate` and `vscode-oniguruma`. For the optional VS Code integration test, copy host-package.json as package.json to a fresh directory and put host-test.js beside it. Use that directory as the development path and host-test.js as the test entry point with the VSIX installed in a separate profile.

To rebuild the catalog, run `node index-stdlib.js /path/to/blood` with a trusted compiler. This command creates a temporary package and reads public APIs with `blood map --docs` and `blood show`. Retain the matching upstream license when rebuilding.

The catalog, its documentation and the adapted Blood grammar are derived from Blood by Anomaly under the MIT license in BLOOD-LICENSE.txt. This is an independent extension.
