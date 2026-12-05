import { useEffect, useRef, useState } from "react";

export default function ChromeReaderSetup() {
  const dialog = useRef<HTMLDialogElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const [folder, setFolder] = useState("");
  const [message, setMessage] = useState("");

  useEffect(
    () =>
      window.alder?.onCommand((command) => {
        if (
          command !== "chrome-reader-setup" ||
          !dialog.current ||
          dialog.current.open
        )
          return;
        dialog.current.showModal();
        setFolder("");
        setMessage("Setting up Chrome Reader…");
        void window.alder!.setupChromeReader().then(
          (path) => {
            setFolder(path);
            setMessage("");
          },
          (error: Error) => setMessage(error.message),
        );
      }),
    [],
  );

  useEffect(() => {
    if (!folder || !dialog.current?.open) return;
    field.current?.focus();
    field.current?.select();
  }, [folder]);

  return (
    <dialog
      ref={dialog}
      className="modal chrome-reader-setup"
      aria-labelledby="chrome-reader-setup-title"
    >
      <header id="chrome-reader-setup-title">Set up Chrome Reader</header>
      {folder && (
        <>
          <p>
            In Chrome, open <code>chrome://extensions</code>, enable Developer
            mode, and choose Load unpacked.
          </p>
          <div className="modal-fields">
            <label>
              Extension folder
              <input ref={field} readOnly value={folder} spellCheck={false} />
            </label>
          </div>
        </>
      )}
      <p role="status">{message}</p>
      <footer>
        <button
          type="button"
          disabled={!folder}
          onClick={() => {
            void window.alder?.writeClipboard?.(folder).then(
              () => setMessage("Path copied."),
              (error: Error) => setMessage(error.message),
            );
          }}
        >
          Copy path
        </button>
        <button type="button" onClick={() => dialog.current?.close()}>
          Close
        </button>
      </footer>
    </dialog>
  );
}
