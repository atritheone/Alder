# Alder in Chrome

The Chrome extension uses the voices available in your desktop copy of Alder. It
highlights the word being spoken in the page and can scroll it into view.

## Set up

1. Open Alder and choose **File → Set up Chrome Reader…**. Alder shows the
   path to the unpacked extension and registers a connector for your account.
   Select the path or use **Copy path**.
2. In Chrome, open `chrome://extensions`, enable **Developer mode**, then
   choose **Load unpacked** and select the folder Alder showed. You can pin
   **Alder** from Chrome’s Extensions menu.
3. Keep Alder running while you listen. Click the extension icon on the
   webpage you want to read. The side panel shows which OS Alder is running on.

Setup uses the current user’s Native Messaging registry key on Windows and
the Chrome profile configuration directory on macOS and Linux. It requires
Chrome 116 or later and a working local Alder voice. Chrome or administrator
policies can restrict loading unpacked extensions or local connectors.

## Listen

- Opening the reader lightly tints readable text on the page. Select a voice
  in the side panel and click any tinted word to read from there. The cursor
  changes to a hand over readable text. The spoken word uses Alder’s animated
  highlight. The rest of the text stays tinted and
  clickable during playback, so you can jump to another passage. Press Escape
  to turn off click-to-read, and choose **Read from here** to turn it on again.
- To read a specific passage, select it on the page and choose **Read selection**.
- The pause and stop icons stay above the first word of the passage. The pause
  icon becomes a play icon, which resumes from the same spot. The side panel
  lets you change speed in 0.05× steps or enter a custom speed from 0.25× to 3×.
  Turn off **Follow on page** to keep the highlight and scroll yourself.
  Closing the side panel ends the reading and removes the tints.

The reader works on visible text in the main webpage. Chrome’s internal pages
and built-in PDF viewer are outside its reach. Each reading is limited to 16,000
characters. You can start another reading farther down the page.

The extension reads the current tab after you click its toolbar icon. It sends
the passage to Alder on the same computer through Chrome’s native connector.
Alder keeps the passage in memory and writes temporary audio during playback.
It discards the audio when the session ends and keeps browser readings out of
the project list and narration library. Chrome saves your voice, speed, and
follow preferences in its extension storage.

Choose **File → Disable Chrome Reader** in Alder to unregister the connector
and end browser playback. Remove **Alder** in `chrome://extensions`
to remove the extension from Chrome.
