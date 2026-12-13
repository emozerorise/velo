# Velo Meet Captions prototype

Load this folder as an unpacked extension using Chrome's extensions page. Use a test profile for evaluation.

## Caption-only guest bot pilot

1. In the extension, paste a Meet link or code and select **เปิดห้องให้บอท**. Chrome opens a dedicated muted tab.
2. Continue without the microphone and camera. Use **Velo Caption Bot** as the guest name and submit **Ask to join** on Google's page. The host's access settings determine whether the guest can be admitted.
3. Once admitted and the participants agree, turn on Meet live captions in the right language. Open the extension from that tab and select **เริ่มอ่านคำบรรยาย**.
4. The popup shows recent caption lines in order with their speaker names. Select **หยุดและปิดแท็บบอท** to exit and clear the lines.

The pilot keeps the last 100 caption lines in Chrome session memory, with the last 15 shown in the popup. Closing the bot's tab or navigating away clears the session. This workflow uses the visible caption tray only, requires no recording permission or audio routing software, and sends nothing to Velo or another service.

## Test speaker names in Chrome

1. Join the Google Meet in the test profile and enable live captions.
2. Open the extension and select **เริ่มทดสอบ**. Have each speaker say a distinct sentence.
3. Reopen the popup and compare the listed names with the names shown in Meet captions. Select **หยุดทดสอบ** to clear the list.

The test keeps up to 20 distinct names in the current Chrome session. It discards them when the test stops, the tab closes, or the tab navigates. The test uses Meet's visible captions and has no connection to Velo or the audio recorder.

## Pair with Velo

The companion Velo build must support **Connect Meet captions** in Live Meeting.

1. In Velo, start a Google Meet recording with the participants' consent. Select **Connect Meet captions** and copy the code.
2. Open the customer meeting tab in Chrome and turn on live captions. Select the Velo extension and paste the code into its popup. Return to the call.
3. Have each speaker say a distinct sentence. Check for **From Meet** beside speakers on matching transcript lines, and use the existing editor to correct any uncertain attribution.

The extension observes the visible caption tray in the selected tab after pairing. Its only destination is the Velo loopback port. The pairing code expires when recording stops. Caption observations stay in memory. Velo retains the names assigned to its own transcript. The original summary workflow and its inputs remain the same.

Google can change the caption tray structure. The prototype leaves short, unclear or overlapping matches unassigned. It does not identify different people using the same physical meeting microphone.
