# ReadMore

ReadMore keeps a long passage folded down to a few lines. Click it, or run a command, and the rest opens. The note stays as it is. If you turn the plugin off, the whole passage is still there.

## Install

Until ReadMore is in the community plugin list, install it from a GitHub release.

1. Download `main.js`, `manifest.json`, and `styles.css` from the latest release. Keep them as separate files.
2. In your vault, create the folder `.obsidian/plugins/readmore/`.
3. Put the three files in that folder.
4. Reload Obsidian. Under Settings → Community plugins, turn ReadMore on.

## Mark a passage

In the editor, put the cursor in a paragraph, or select one or more paragraphs. Open the command palette and run `Toggle Read More region`. The same command takes the fold off.

You can give that command a shortcut under Settings → Hotkeys. Search for `Toggle Read More region`.

You can also type the marks yourself. Each one goes on its own line:

```markdown
<!-- readmore -->
The paragraphs you want to fold.

Another paragraph in the same passage.
<!-- /readmore -->
```

A passage can be one paragraph or several. Lists, quotes, and the rest of your Markdown keep their formatting.

To use a different line count for one passage, put the number on the opening line:

```markdown
<!-- readmore lines=5 -->
```

Leave the number out and ReadMore uses the count from settings.

An opening mark with no closing line does nothing, so the rest of the note stays visible. Marks inside a code block are left alone.

## Open and close

Click a folded passage to open it. Click Show less to fold it again.

Turn off **Open by clicking the passage** if you only want the command. The command is `Open or close passage`.

In the editor, that command opens or closes the passage at the cursor. The text you open is the normal note, so you can edit it. Pressing the down arrow on the last visible line opens the passage, so you are not typing where you cannot see. In reading view, the command opens or closes every passage in the note.

The next time you open the note, passages start folded again. ReadMore does not save that in the file.

A passage shorter than the line count is left as it is. It does not get a label.

## Settings

Open Settings → ReadMore.

- **Visible lines.** How many lines stay on screen while a passage is folded. The default is 3.
- **Show a fade when folded.** The last line fades out, so the cut does not look like the end of the text.
- **Show the label.** The words under a folded passage, and under an open one. The defaults are "Read more" and "Show less".
- **Open by clicking the passage.** Turn this off to open and close only with the command.

In source mode the marks and the full text are always visible. That is where you edit the marks by hand.

## If you turn the plugin off

The passage is ordinary Markdown between two HTML comments. Obsidian does not show those comments in reading view, so you still see the whole passage, formatting included. In source mode the comment lines are visible, and you can delete them when you no longer want the passage marked.

## Building

From this folder:

```
npm install
npm run build
```

That writes `main.js`, which is the file Obsidian loads.

## License

MIT
