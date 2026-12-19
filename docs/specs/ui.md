# Shared window

## Goal

The shared Verse window stays a dark, terminal-flavored operator console. Text, contrast, labels, and chat stay easy to use. Colors are retro-modern: warm charcoal, cream body text, sage panels, amber actions, and phosphor green as the live accent.

Web and the desktop app are a local desktop: icons open windows. Chat can run in a Terminal window or in a Chat window. The desktop app fills a native OS window. That window has no File, Edit, View, or Window menu bar. Inside it, the Verse menu bar, icons, and inner windows sit under the OS title bar. The git window fills a native OS window and keeps a compact terminal header. It has no File, Edit, View, or Window menu bar. In the git window, the conversation is a terminal transcript.

## Non-goals

- PostHog branding, mascots, wallpaper art, or licensed fonts.
- A light theme.
- New gateway features, packs, or model calls from a renderer.
- Showing an API key, connector secret, or other credential in the UI.
- A full operating system: no files on the desktop, no nested apps, no saved window layout.

## Surfaces

| Surface    | Layout                                    | Screens                                        |
| ---------- | ----------------------------------------- | ---------------------------------------------- |
| Web        | Menu bar, desktop icons, openable windows | Onboarding, Home, Terminal, Chat, Hub, Observe |
| Desktop    | Native window, same local desktop as web  | Onboarding, Home, Terminal, Chat, Hub, Observe |
| Git window | Native window, terminal header, tabs      | Home, Terminal                                 |

Shared tokens live in `packages/ui/src/tokens.css`. Desktop, web, and the git window import that file. Chrome, nav, and labels use a sans face. Terminal chat, prompts, tool output, and Observe debug text stay mono.

Observe is a trace inspector. The turn list, waterfall tree, and span details use Verse tokens. Kind labels, message roles, and tool summaries are the primary reading surface. Raw JSON is a collapsed hint.

Web and desktop windows open from icons or the menu bar. A window can be focused, dragged, and closed. Terminal and Chat share the same gateway session. Home can open Terminal. On a narrow screen, the open window fills the page.

Web, desktop, and git Terminal show a prompt, a scrolling transcript, and a command line. User lines start with the prompt. Replies are plain output. Tools and errors stay mono. Enter runs the line.

Focus uses one mark. A text field changes its own border. A composite composer marks the outer frame. A focused web or desktop window marks the title bar. Keyboard focus on a button or tab keeps one outline. Nested brass boxes around the same control are out.

## Color

| Role                               | Use                                      |
| ---------------------------------- | ---------------------------------------- |
| Canvas, window, panel, row, border | Warm charcoal surfaces                   |
| Cream                              | Ordinary body text                       |
| Muted                              | Labels that stay readable on sage panels |
| Green                              | Active nav, caret, ready, success        |
| Amber                              | User text and primary actions            |
| Coral                              | Errors                                   |

## Acceptance

| Id            | Check                                                                                                                        |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| spec-kept     | This spec stays in the tree after the change.                                                                                |
| tokens        | Shared tokens drive desktop, web, and git.                                                                                   |
| contrast      | Body text is cream on warm charcoal. Muted labels stay readable on sage panels.                                              |
| accents       | Green marks live state. Amber marks user text and primary actions. Coral marks errors.                                       |
| web-shell     | Web is a local desktop with icons and windows. Terminal keeps the prompt chrome.                                             |
| chat-app      | Web and desktop Chat is a separate window with a message composer.                                                           |
| desktop-shell | Desktop uses the same local desktop as web: icons and windows. The native window has no menu bar.                            |
| desktop-term  | Desktop Terminal is a prompt and transcript, with no chat bubbles or You/Verse labels.                                       |
| git-window    | The git window stays conversation-only, with the terminal header and tabs.                                                   |
| chat          | Chat shows user, reply, tool, and error as distinct rows, with a Send button.                                                |
| tool-json     | Tool JSON is summarized. The raw payload stays available.                                                                    |
| observe       | Observe lists turns by user prompt, draws a waterfall tree, and shows readable span Input and Output. Raw JSON stays a hint. |
| no-key        | Renderers still never see a key.                                                                                             |
| hub-list      | Hub lists agents, skills, packs, connectors, and remote agents first. Add opens a dialog. The card shows the active agent's todos.          |
| focus         | A focused field, composer, or window shows one focus mark, with no nested brass boxes.                                       |
