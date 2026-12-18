# Changelog

All notable user-facing changes to Vellum are documented in this file.

## Unreleased

- App: unsaved edits are now written to disk as soon as the app window is hidden or minimised, not only on close.
- Windows: the app executable is now named `vellum-dm-studio.exe` (it was `vellum.exe`), so Discord no longer shows it as the game "Vellum". The app data folder and settings are unchanged.
- Android (experimental): the project can now be built for Android with `npm run tauri android dev`; the in-app updater is hidden there.
- Android (experimental): pushing a tag `android-vX.Y.Z` now builds a signed arm64 APK and publishes it as a GitHub pre-release, so the app can be updated in place (for example with Obtainium) without uninstalling.
- Android (experimental): the launcher icon is now the Vellum icon instead of the default Tauri one, and the UI no longer slides under the status bar, the navigation bar/dock or the keyboard.

## Windows 0.8.0 — 2026-12-05

- App: several things can now be shown to players at once. A new **Shown** tab in the live session lists everything players can see, who sees it, and lets you hide each item or all of them. On their phones, players get a **Shown** tab to reopen anything after closing the popup, so a handout or an item given to them stays available. The list is saved with the session, and you can also give things to characters whose player is not connected.

## Windows 0.7.0 — 2026-12-05

- App: new **Mixer** in the live session’s Sounds tab: set the overall volume and, for each sound playing, change its volume, pause and resume it, switch looping on or off, stop it and, for audio files, jump to any point. Volume and loop choices are kept for the next time you play that sound, until you close the app.

## Windows 0.6.0 — 2026-12-05

- App: portraits and asset images are now saved as files in the `media/images` folder instead of inside the database, so saving and loading stay fast however many pictures you have. Existing images are moved automatically the first time you open the app, after a `premedia` backup of the old database that is never auto-deleted. JSON exports still contain the images; backups in the backups folder now refer to the media folder, so keep it when copying your data by hand. An older version of the app cannot display moved images.
- App: fixed the desktop app freezing when adding or playing a long custom sound: the file is now saved in one binary transfer and played directly from disk, so a track over an hour long starts almost immediately. Stopping a sound while it is still loading no longer starts the built-in synthesizer instead, and a failed upload now shows an error.

## Windows 0.5.0 — 2026-12-05

- App: typing in the story editor is much smoother: edits are saved shortly after you pause instead of on every keystroke, and the page preview no longer holds back the text.
- App: new **Edit page** view in the story editor to edit text, headings, lists, read-aloud and DM note boxes and table cells directly on the rendered page.
- App: in **Edit page**, the `/` menu and the `@npc[`, `@sfx[`… pickers work while you type, and the Resources panel inserts where you last had the cursor.
- App: in **Edit page**, add and delete table rows and columns, create, edit and swap encounters and statblocks, and move or delete tables, boxes, encounters and statblocks.

## Windows 0.4.2 — 2026-11-08

- Windows: Fixed `vellum-cli` failing after an update with `ERR_MODULE_NOT_FOUND` for `lib/assets.mjs`: the installer flattened the CLI's `lib` folder and the `skills/vellum-cli` folder. They now install with their folder structure (updating or reinstalling repairs it), and the CLI reports a clear error if `lib` is ever missing.
- Windows: Fixed updates sometimes failing at `cloudflared.exe`: the app now stops the live-session tunnel before installing an update, and the installer/uninstaller terminates a leftover `cloudflared.exe` from the Vellum folder (other cloudflared processes are not touched).
- Windows: Live session layout: a quick-log box is now always visible in the right column (default category "General", optional details), scene sheets moved into a new "Sheets" tab, and log entries can now be edited as well as deleted.

## Windows 0.4.1 — 2026-11-08

- Windows: Fixed the installer wiping the user PATH on update: when your PATH was long, the installer replaced it with just the Vellum `bin` folder (breaking `node`, `cargo`, etc. in new terminals). It now edits PATH safely, keeps `%VAR%` entries, never adds the Vellum folder twice, and leaves PATH untouched on any error.

## Windows 0.4.0 — 2026-11-08

- App: The Story Editor now leaves much more room to write. Scenes are a slim numbered column that expands on hover, the three toolbars are replaced by a floating insert bar (type `/` at the start of a line for the full menu), and sounds, NPCs, assets and encounters live in a collapsible dock at the bottom with quick chips for what is pinned to the scene. Typing inside `@npc[`, `@statblock[`, `@sfx[`, `@asset[` or `@encounter[` opens a picker with text search and label filters (use the arrow keys and Enter); the expanded dock has the same search and label filter. The duplicate "Saved" indicator is gone.
- Windows: New `vellum-cli skill install` command installs (and later updates) the Vellum skill for your coding agents in the folders they read by default: Claude Code (`~/.claude/skills`), Codex, Gemini CLI and Cursor (`~/.agents/skills`) and Antigravity (`~/.gemini/config/skills`), so agents use `vellum-cli` from any folder. Use `--agent`, `--scope project` and `--dry-run`; `vellum-cli skill status` shows whether they are up to date. Re-run it after updating Vellum.
- App: Scene encounters can now have labels, like characters, assets and sounds: add them in the encounter editor (with autocomplete), see them as chips in the scene's encounter list, and reuse them across the app. Also fixed the encounter editor layout, where a long creature name pushed the label field and delete button outside the creature row.
- App: Agent and CLI documentation now tells coding agents to use the globally installed `vellum-cli` (it never opens the app window; bare `vellum` launches the app) and explains which database the CLI edits. Documentation and `--help` text only; no change in behaviour.

## Windows 0.3.0 — 2026-11-08

- App: Labels for assets, characters (PCs, NPCs, monsters) and sounds. Add free-text labels in each editor (with autocomplete from labels you already use), see them as chips in the lists, and filter any list by one or more labels from the new "Labels" menu (click a chip to filter by it). In the CLI use `--labels`, `--add-label`, `--remove-label` and `--label`, plus `vellum labels list|rename` and `vellum sfx update`. Labels reuse the existing tags of each entity, so nothing is migrated.
- App: New "Assets" entity: images with a caption and tags, managed in the new Assets tab (and via `vellum assets` in the CLI). The image is optional and can be framed (pan, zoom, 16:9 / 4:3 / 1:1 / 3:4) in an editor like the portrait one. Tag one in scene text with `@asset[Name]` (or the new "Insert @asset" menu in the Story Editor); clicking it opens the image.
- App: Showing content to players is now done from the entity itself. Click a tagged character, NPC, monster or asset in the Live Console and use the new "Show to players" panel next to its window: show it to everyone or only to selected connected players. Only stored entities can be shown; the old character picker in the QR dialog is replaced by a status line with a Stop button.
- App: On the players' phones, the character picker now shows each hero's portrait and an expandable "Show details" section (stats, background, personality, story) to help choose.
- Windows: CI now runs only on pull requests into `main`, release tags and manual runs, not on every PR into `dev` (contributor workflow only; no change for users).
- App: Markdown rendering now supports 4th-level headings (`#### Title`), e.g. `#### 1. Captain Vane (Marquisate)`, in adventure and scene text.

## Windows 0.2.0 — 2026-10-25

- App: Spell slots and class resources (ki, sorcery points, bardic inspiration, rage...). Set the slots per level and any named resources in the character editor (Features & Spells tab); the Live Console's party panel shows tappable slot markers, resource counters and Short rest / Long rest buttons, and players can tick their own slots and resources off from the new Magic tab on their phone. A rest restores slots and resources only, not hit points.
- App: Redesigned phone views for live sessions: a tabbed character sheet (Overview, Actions, Gear, Story) with the character portrait, a combat screen with turn order, a "your turn" banner and action trackers, and a "Show to players" control in the QR dialog that displays a character's portrait and name on every phone. Combat shows enemies as a health word only (Unhurt, Wounded, Bloodied, Down) and never reveals other characters' hit points.
- App: Players scanning the live-session QR now enter a nickname and pick their character on the phone (the nickname becomes the player name of that character in the instance) and see a read-only sheet (stats, HP and conditions kept up to date, actions, traits, equipment, notes). Each character can be taken by one phone only; the DM can release it from the QR dialog. Other characters, monsters and DM notes are never sent to phones.
- App: Add live session access for players: the new "Players (QR)" button in the Live Console starts a local server and shows a QR code. Phones scan it to connect, over the local Wi-Fi or from any network through a free Cloudflare tunnel (no account needed; the tunnel binary is bundled with the installer). This first step shows the connection status; player sheets and the combat screen follow.
- App: Death saving throws in combat. A player character at 0 HP now shows a panel with success and failure markers instead of being struck out: type a d20 result or let the app roll, tap the markers to correct them, or stabilize. Natural 20 brings them back with 1 HP, a natural 1 counts as two failures, damage at 0 HP adds a failure, massive damage kills outright, and healing clears the tally. Fallen heroes are listed in the combat log entry. On the player's phone, a character at 0 HP sees their own death saves (dying, stable or dead), and hit points and conditions now follow the fight in real time; other players only see that a fallen ally is down or dead.
- App: A combat started by mistake can now be cancelled from the combat header; it is discarded without adding anything to the timeline or changing anyone's hit points.
- App: Starting a combat now opens a "Roll initiative" dialog. Type the result of each roll for every character, player or not, or tap the dice button next to a field to roll a d20 with that character's initiative modifier. Fields left empty are rolled automatically. The same dialog appears when adding creatures to a combat in progress, and the turn stays on whoever is acting.
- App: Fix characters losing their equipment, personality traits, ideals, bonds, flaws, other proficiencies, immunities and spellcasting ability when the app saved or reloaded the database. Data already lost cannot be recovered, but automatic backups from before the loss still contain it.

## Windows 0.1.5 — 2026-10-25

- Windows: Fix CLI bundling in installer by mapping resources directly to `bin/`, ensuring only `bin/` is in user PATH, providing dedicated `vellum-cli` aliases, and making `vellum.exe` CLI-aware so executing subcommands from a terminal runs the CLI instead of launching the GUI window.

## Windows 0.1.4 — 2026-10-25

- App: Add interactive character portrait framing and cropping modal with real-time statblock and token previews:
  - Automatic framing/crop dialog immediately after uploading an image file or via the new "Adjust Framing / Crop" action in the character sheet editor.
  - Interactive pan and zoom controls (drag to pan, mouse wheel zoom, zoom slider with +/- buttons, reset button, and rule-of-thirds grid guides) ensuring character faces, monsters, or focal details are never cut off.
  - Synchronized real-time live previews displaying both square statblock card framing and circular combat token avatar framing side-by-side.
  - Relocated portrait in `StatblockCard` to the upper right corner to optimize space utilization and align with the official 5e statblock PDF layout, with an interactive hover crop trigger directly from the live preview.
  - Preservation of original uncropped image source (`portraitOriginalUrl`) so users can re-adjust framing at any time without re-uploading.

## Windows 0.1.3 — 2026-10-25

- Windows: Bundle the Vellum CLI (`vellum`) and agent skills inside the Windows installer, automatically adding the Vellum installation path to the user's PATH environment variable so AI coding agents and users can run `vellum` from any terminal.
- App: Rename database storage file from `dnd5e-db.json` to `vellum-db.json` across desktop and local server storage with transparent backward compatibility (existing `dnd5e-db.json` databases are automatically migrated and renamed upon first run).
- App: Add automatic desktop AppData discovery in the Vellum CLI so it can directly inspect, create, and update adventures, scenes, encounters, and characters from the installed desktop app without needing manual `--db` path configuration.
- App: Live external database synchronization: Vellum now detects external updates to `vellum-db.json` in real time (via window focus, visibility change, and lightweight background mtime check), automatically reloading adventures, scenes, encounters, and characters without restarting the app or overwriting changes, with a subtle update toast indicator.

## Windows 0.1.2 — 2026-10-24

- Windows: Deleting an adventure, scene, encounter, character sheet, party, play instance or sound now asks for confirmation first.
- Windows: Leaving the character sheet editor or the PC creation wizard with unsaved changes now asks whether to save, discard or keep editing.
- Windows: Update dialog is now centered in the window and scrolls when tall, instead of being cut off at the top.
- Windows: Character sheet editor is organised in tabs that follow the official sheet (Identity, Abilities & Skills, Combat, Senses & Proficiencies, Features & Spells, Gear & Story). New fields: size, senses and languages with one-click presets, other proficiencies, damage and condition immunities, spellcasting ability with spell DC / attack bonus, equipment, personality, ideals, bonds and flaws. All controls keep a fixed minimum size. The official PDF export includes the new fields.
- Windows: PC creation wizard now has five steps: identity, race and class, ability scores (standard array, point buy, 4d6 roll or manual), background and skills, details and equipment. Saving throws, skills and passive perception are computed on creation.

## Windows 0.1.1 — 2026-10-24

- Windows: Story Editor layout. The Sounds / Encounters / NPCs panel now sits under the scenes list in a fixed-width left column (scrolling internally), so the Markdown source and Page preview get the full remaining width.

## Windows 0.1.0 — 2026-10-24

- Windows: In-app updates. The app checks GitHub Releases a few seconds after launch and shows a dot on the new download icon in the header when a newer version exists; the dialog shows the release notes, takes an automatic data backup, then downloads the signed installer and restarts the app. You can also check manually at any time. Pre-release builds (`-rc`) are never offered.

- Windows: Calmer, less cluttered UI: muted color palette, slimmer header with a single Data & Backups button (export, import and restore live there), quieter footer, and a new layout for every page: Dashboard with a "continue playing" card and compact lists, Story Editor with a tabbed scene-details panel and a collapsible adventure details bar, Live Session with a single tabbed side panel (Scenes, Party, Sounds, Log), Characters with one filter row and a single "New" menu, and SFX as a compact list.
- Windows: A fresh install no longer ships demo adventures, characters, parties or sessions; only the built-in sound library is included. Built-in sounds are now generic (no demo-specific names), with two new ones (Cave Wind, Dice Roll), and their names follow the UI language. Existing data is untouched.
- App: Add real-time auto-save status indicator and manual save trigger in Adventure Studio:
  - Contextual status badges displaying real-time save state (`Saving...`, `Saved (HH:MM:SS)`, `Save Error`) in the Adventure Studio top bar and directly above the Homebrewery Markdown editor.
  - Interactive save trigger and keyboard shortcut (`Ctrl+S` / `Cmd+S`) allowing users and DMs to instantly verify or force persistence with visual feedback while authoring one-shots, campaign modules, and scenes.
  - Improved header storage status button visibility on medium/laptop screens (`md`).

- App: Add comprehensive Data Preservation, Automatic Backup, and Schema Migration engine across frequent application updates:
  - Atomic disk writes (`fs::write` to temporary file + disk flush + atomic rename) in Tauri desktop backend and local dev API to guarantee zero file truncation or corruption even during power failure or sudden crashes.
  - Automatic rolling snapshots in `backups/` directory (up to 20 retained snapshots) created every 15 minutes of activity, prior to database imports/restores, and before schema upgrades.
  - Dedicated local media storage (`media/audio/` in AppData) for 3–5 minute audio files and soundscapes: audio files are saved directly to disk and referenced cleanly, keeping the JSON database lightweight, instantaneous to save, and under 200 KB.
  - Schema migration runner and defensive normalizer (`normalizeDatabase` / `migrateDatabase`) ensuring old or partial database snapshots always initialize with safe defaults without crashing UI components or losing custom entities.
  - Dedicated interactive Data Preservation & Backups Manager modal (`DataBackupModal`):
    - **Ripristina Backup ("Restore Backup")**: restores the full application state to any historical snapshot, with an automatic pre-restore safety copy taken first.
    - **Integra Backup ("Integrate / Merge Backup")**: merges all missing campaigns, adventures, characters, sessions, and SFX from a backup (local or uploaded JSON) into the active database, without deleting or overwriting any unrelated current data.
    - **Esporta Backup**: downloads a standalone JSON snapshot.
    - **Sync Official 5e Content**: non-destructively syncs newly released official adventures, pre-gens, and SFX.
    - **Open Data Folder**: reveals the AppData / local data directory in Windows Explorer or macOS Finder with one click.

- App: Replace cramped modal dialogs with full-page dedicated views for Character (PG) Creation and Character Sheet Editing:
  - Full-page Supervised PC Creator (`SupervisedPgCreateView`) with spacious race and class cards, starting level slider, live attributes preview, and dual options to either "Save Direct to Repository" or "Customize in Full Editor".
  - Full-page Character Sheet Editor (`FullPageCharacterEditor`) providing generous workspace, sticky action header (`Save Sheet`, `Level Up ▲`, `Export Official 5e PDF`), toggleable sticky live Statblock Preview panel, and bottom actions.
  - Fix overlapping and crowded labels in character sheet editor: decoupled presets dropdowns and Level-Up buttons from field labels so they never collide or wrap awkwardly.
  - Fix character header and badge squeezing in `StatblockCard`: separated character identity and portrait from card action buttons into an action toolbar so titles, names, and badges never get squished into narrow columns.

- App: Add Supervised PG Creation, Editing, and Level-Up system for D&D 5e Player Characters (Blueprints and Active Heroes):
  - Guided creation wizard selecting Race, Class, and Level with automatic assembly of standard D&D 5e SRD traits, HP formulas, and class features.
  - Automatic source tagging for added traits and abilities (e.g. `(Elf) Darkvision`, `(Elf) Keen Senses`, `(Fighter) Action Surge`, `(Fighter) Second Wind`).
  - Real-time rules validation advisory banner checking HP ranges, hit dice formulas, saving throw proficiencies, proficiency bonus, and ability scores with one-click standard alignment.
  - Non-blocking Master authority: The Dungeon Master is ALWAYS the final decision maker; all inputs support custom/homebrew values and a prominent "Continue anyway / Master Override" mechanism.
  - Interactive Level-Up Wizard supporting both Pre-Gen Blueprints and active campaign PCs, with target level jumping, average or rolled HP calculation, proficiency bonus scaling (+2 to +6), new feature unlock checklists, and notification badges for pending choices (ASI/feats, subclasses, expertise).
  - Dual-save pathways for Blueprints: "Save as New Leveled Blueprint" (preserving lower-level templates) vs "Update Existing Blueprint".
  - CLI command `vellum characters level-up <id> --to-level <N> [--save-as-new] [--name <name>] [--json]` for AI agent automation.

- App: Add cross-platform `Makefile` (Unix/Linux/macOS/Windows) and Windows PowerShell scripts (`dev.ps1` and `build.ps1`) for starting the development server and building the application.
- App: Add Pre-Gen PC Blueprints, player/instance PC instantiation, session-only custom PCs in the Live Session Console, full D&D 5e 18-skill & 6-saving-throw matrix with proficiency/expertise calculation, character/NPC/monster portraits, and official D&D 5e PDF Character Sheet & Statblock export.
- App: Add comprehensive Vellum CLI (`npm run cli -- ...`) and AI agent skill (`skills/vellum-cli/SKILL.md`) for programmatic CRUD operations on stories, characters/PGs, campaigns, parties, encounters, instances, and DB maintenance with `--json` support and integrity validation.
- App: Translate application, documentation, and default starter adventure to English (`EN`), and add multi-language UI support with an instant `EN` / `IT` switcher in the header.
- Windows: Initial MVP of Vellum with Homebrewery-style D&D 5e editor, global PC/NPC/Monster repository, multi-instance session runner, integrated Combat Tracker, and multi-track SFX Soundboard.
