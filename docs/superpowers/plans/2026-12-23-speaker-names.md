# Speaker name proposals
Use the selected summarizer and anonymous transcript turns after voice grouping. Keep existing names and summaries unchanged until a person explicitly accepts and saves. No audio, aliases, file paths or summary instructions go to the model.

1. In summary/speaker_names.rs, batch numbered raw turns within context, extract introductions and direct questions, validate each against the cited turn and reply. Reject missing, third party and contradictory evidence. Cover these cases with tests.
2. In commands/summary.rs bind requests to the current file revision, grouping draft and provider. Use the existing chat lease, credentials, local recording guard and cancellation. Require explicit action for remote transmission.
3. In SpeakerReview.vue show candidates and listenable evidence, allow manual entry and skip. Ignore obsolete results after reassignment or file change. Verify localized UI and tests.
4. Test the saved recording with local Ollama only. Compare evidence to audio, report tentative vs verified results and run build checks. No release or commits.
