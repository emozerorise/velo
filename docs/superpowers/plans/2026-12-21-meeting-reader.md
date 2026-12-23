# Velo meeting reader implementation plan

**Goal** Bring the approved wave player, article with timeline, persistent chat and PDF export to the reading workspace.

**Architecture** Keep the existing Vue/Pinia stores, summary parser, Tauri dialogs, chat transport and single libmpv viewport. Share verified meeting data across the article, transport, chat and a lazy local PDF writer.

**Tech stack** Vue 3, TypeScript, Tauri 2, pdfmake, Vitest.

**Spec** Approved velo-wave-player mockup and PLAN.md sections 6, 15, 20 and 31.

## Global constraints

Keep Thai and English labels, cached Markdown, local processing, remote warnings and video controls. Never invent owners, dates or timestamps. Preserve pending ASR changes. Work in this checkout without committing.

## Review focus

Cover missing and ambiguous references, unsent drafts on media change, compact windows, cancelled file dialogs and long Thai text on more than one page. Do not expose audio commands for caption-only sessions.

## Tasks

- [x] Add tests/unit/meetingReader.test.ts. Assert that meetingMoments(sections, segments) deduplicates and sorts validated references and never links unknown labels. Verify activityBins(segments, duration, count) bounds and gaps. Run npm test -- tests/unit/meetingReader.test.ts before and after src/utils/meetingReader.ts.
- [x] In TranscriptPanel.vue and SummaryTab.vue present header tabs, current media metadata, flowing prose, decisions, tasks and a chronological MeetingTimeline.vue. Keep regeneration, transcript search, timestamps, stale and omission notices. Run summaryReading and summaryNavigation suites.
- [x] In PlayerShelf.vue mount MeetingPlayer.vue for the reader. Test skip by ten seconds, absolute scrubbing, speed, moving, hiding and compact controls with the existing player store. Preserve the viewport observer.
- [x] Dock InlineChat.vue and ChatComposer.vue, reference a selected segment in the outgoing question without replacing a draft. Verify quoted context, cancellation, dictation and existing inlineChat and chatStore tests.
- [x] Add MeetingPdf.vue and src/services/meetingPdf.ts. Create a local A4 PDF using bundled Thai fonts, review before saving and write bytes only to a user-selected PDF. Check cancellation, header bytes, text and page count.
- [x] Run npm run build, npm run lint and npm test. Review the diff and visually inspect the integrated reader with sanitized fixtures.
