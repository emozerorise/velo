# Velo reader consistency implementation plan

**Goal**

Keep the meeting reader's navigation, scale and palette throughout the app.

**Architecture**

Use the existing Vue workspace for all reading states. Keep article availability separate from the layout so no source, transcription and generation retain their own actions. Share CSS variables across the window and teleported dialogs.

**Tech stack**

Vue 3, Pinia, Tailwind, Vitest, Tauri.

**Spec**

The supplied home screenshot and the current meeting summary in src/components/transcript/TranscriptPanel.vue.

## Global constraints

Retain Thai and English, both themes, keyboard focus, file history, user font choices and native video transparency. Do not start recording or inference as a side effect of navigation.

## Review focus

Check home without media, audio without a summary, narrow navigation, long Thai labels, and an existing summary after a round trip.

## Steps

- [x] Add a welcome navigation check in tests/unit/inlineChat.test.ts and verify it fails before implementation.
- [x] Use the reader sidebar and toolbar in TranscriptPanel.vue. Keep WorkspaceRail.vue tool actions and focus handling. Test workspaceTools and readingWorkspace.
- [x] Restyle WorkspaceWelcome.vue and file preparation screens around a single title, clear import action and compact guidance. Check short windows.
- [x] Reuse theme.css colors, type and button geometry across settings, common dialogs, live meetings and media controls. Retain the video layer and recording states.
- [x] Run Vitest, vue-tsc, lint and build. Verify home, settings and a saved article in Velo.
