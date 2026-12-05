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
3. Approve website access if the browser asks. In Alder’s extension details,
   set **Site access → On all sites** to enable reading across HTTP and HTTPS
   webpages. If you just loaded or reloaded Alder, refresh any webpages that
   were already open.

Setup uses the current user’s Native Messaging registry key on Windows and
the Chrome profile configuration directory on macOS and Linux. It requires
Chrome 116 or later and a working local Alder voice. Chrome or administrator
policies can restrict loading unpacked extensions or local connectors.

## Listen

- The extension lightly tints article text when the webpage loads, including
  short paragraphs, quotes and section headings within the article. Elsewhere,
  Alder highlights substantial text blocks. Standalone headings, short labels,
  navigation and controls stay untinted. Click any tinted word to start
  Alder’s local speech service and read from there,
  even with the desktop app and browser side panel closed. The cursor changes
  to a hand over readable text. The spoken word uses Alder’s animated highlight.
  The rest of the text stays tinted and clickable during playback, so you can
  jump to another passage. Links and text selection keep their browser behavior.
- Open **Alder** beside the address bar to choose a voice or change speed.
  To read specific text, including a short line, select it and choose **Read selection**.
- Under **Site settings**, turn off **Enable reading before opening Alder** to
  wait until you open Alder for a tab. Once enabled, reading stays available in
  that tab until you close it or restart the browser.
- Enter websites under **Blocked domains** and choose **Save domains**. A
  domain blocks reading on itself and all of its subdomains, even when the
  panel is open. Changes take effect in open tabs and stop any reading on a
  newly blocked site.
- The pause and stop icons stay above the first word of the passage. The pause
  icon becomes a play icon, which resumes from the same spot. The side panel
  lets you change speed in 0.05× steps or enter a custom speed from 0.25× to 3×.
  Changing speed keeps the voice’s pitch.
  Turn off **Follow on page** to keep the highlight and scroll yourself.
  The webpage keeps playing when you close the side panel. Click Stop or press
  Escape to stop. Chrome keeps the service warm for 30 seconds after the last
  reader disconnects.

The reader works on visible text in the main webpage. Chrome’s internal pages
and built-in PDF viewer are outside its reach. Each reading is limited to 16,000
characters. You can start another reading farther down the page.

The extension sends the passage directly to Alder’s speech service through
Chrome’s native connector when you start reading. Playback begins as soon as
the first checked section is ready. Pause and Play keep the same audio position.
Alder keeps the passage in memory and writes temporary audio during playback.
It discards the audio when the session ends and keeps browser readings out of
the project list and narration library. Your Chrome profile remembers the
selected voice, playback speed, follow preference and site settings between
browser launches.

Choose **File → Disable Chrome Reader** in Alder to unregister the connector
and end browser playback. Remove **Alder** in `chrome://extensions`
to remove the extension from Chrome.
