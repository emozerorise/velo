# Velo reader visual parity implementation plan

**Goal** Match the complete Velo meeting summary to velo-wave-player.html with the font stack observed on chatgpt.com.

**Architecture** Scope the reference colors, font, and 750px reading width to the existing Vue reader. Keep the native media viewport, meeting sources, chat, and library actions in their existing stores.

**Tech stack** Vue 3, Pinia, CSS, Tauri 2, Vitest.

**Spec** velo-wave-player.html, last player placement above chat, initially hidden. See PLAN.md sections 6, 15, 31.

## Global constraints
Keep Thai and English UI, the current logo, keyboard access, native macOS titlebar clearance and local processing. No fabricated meeting details. Preserve unrelated work. No commits.

## Review focus
Check desktop collapse and narrow drawer separately, long filenames, unstamped or stale sources, mixed Thai and Latin text, and remote chat disclosures.

## Tasks
- [x] In tests/unit/inlineChat.test.ts exercise sidebar collapse/reopen, file and folder choices, and reader context. Run targeted tests to reproduce missing controls.
- [x] In TranscriptPanel.vue, ReadingSidebar.vue and LibraryBrowser.vue apply the reader palette and system font, compact library actions, sort, search and theme. Verify with inlineChat and workspaceTools.
- [x] Align title, summary paragraphs, assigned rows, timestamps, and chapters in SummaryTab.vue and MeetingTimeline.vue. Verify metadata, table and timing behavior with meetingReader and summaryReading.
- [x] Match quick actions, local context, input controls and player sizing in InlineChat.vue, ChatComposer.vue and MeetingPlayer.vue. Check both languages, privacy and player tests.
- [x] Run npm run build, npm run lint, npm test and git diff --check. Inspect real Velo, desktop and narrow layouts and compare the result with the reference.
