import { useEffect, useRef, useState } from 'react';
import './Hud.css';
import type { MatchErrorDetails } from '../game/match';
import { ROOM_CODE_PATTERN, roomCodeFromText } from './roomCodeText';
import { RoomCodeKeypad } from './RoomControls';

export interface ErrorModalProps {
  readonly details: MatchErrorDetails;
  readonly onNewRoom: () => void;
  readonly onRetry: () => void;
  readonly onDismiss: () => void;
  /** Joins a corrected code; offered when a join found no room. */
  readonly onJoin: (code: string) => void;
  readonly controllerActive?: boolean;
}

/** The mistyped code, selected so the player can type over it or fix one character. */
function CorrectCode({ wrongCode, onJoin, controllerActive = false }: {
  wrongCode: string;
  onJoin: (code: string) => void;
  controllerActive?: boolean;
}) {
  const [code, setCode] = useState(wrongCode);
  const [keypad, setKeypad] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    field.current?.focus();
    field.current?.select();
  }, []);
  const valid = ROOM_CODE_PATTERN.test(code);
  return (
    <form className="yard-modal__join" onSubmit={(event) => {
      event.preventDefault();
      if (valid) onJoin(code);
    }}>
      <label htmlFor="yard-correct-room">Room code</label>
      <div className="yard-gate__row">
        <input id="yard-correct-room" ref={field} className="yard-input yard-room-code" value={code}
          onClick={() => { if (controllerActive) setKeypad(true); }}
          onChange={(event) => setCode(event.target.value.toUpperCase().replace(/\s/g, ''))}
          onPaste={(event) => {
            const pasted = roomCodeFromText(event.clipboardData.getData('text/plain'));
            if (!pasted) return;
            event.preventDefault();
            setCode(pasted);
          }}
          aria-invalid={!valid} autoComplete="off" autoCapitalize="characters" spellCheck={false} />
        <button type="submit" data-controller-default className="yard-button yard-button--primary" disabled={!valid}>Join</button>
      </div>
      <small>{valid ? 'Check each character. O and 0, and I and 1, look alike.' : 'A room code has 6 letters or digits.'}</small>
      {controllerActive ? <button type="button" className="yard-button" onClick={() => setKeypad(true)}>Enter code</button> : null}
      {keypad ? <RoomCodeKeypad code={code} canJoin={valid}
        onChange={setCode}
        onJoin={() => { setKeypad(false); onJoin(code); }}
        onBack={() => setKeypad(false)} /> : null}
    </form>
  );
}

export function ErrorModal({ details, onNewRoom, onRetry, onDismiss, onJoin, controllerActive = false }: ErrorModalProps) {
  const [copied, setCopied] = useState(false);
  const notFound = details.kind === 'room-not-found';

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onDismiss();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onDismiss]);

  const copyDetails = async () => {
    try {
      const text = [
        `Title: ${details.title}`,
        details.code ? `Code: ${details.code}` : null,
        details.roomCode ? `Room: ${details.roomCode}` : null,
        `Message: ${details.message}`,
        `Technical: ${details.technical}`,
      ]
        .filter(Boolean)
        .join('\n');
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard write failed; non-fatal
    }
  };

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="wreck-yard-error-title"
      className="yard-modal"
      onClick={(e) => {
        if (e.target === e.currentTarget) onDismiss();
      }}
    >
      <div className="yard-plate yard-modal__card">
        <div className="yard-modal__stripe" aria-hidden="true" />
        <div className="yard-modal__head">
          <span className="yard-modal__badge" aria-hidden="true"><span>!</span></span>
          <div className="yard-modal__text">
            <div id="wreck-yard-error-title" className="yard-modal__title">{details.title}</div>
            <div className="yard-modal__message">{details.message}</div>
          </div>
          <button type="button" aria-label="Dismiss error modal" className="yard-modal__close" onClick={onDismiss}>✕</button>
        </div>

        {notFound ? <CorrectCode key={details.roomCode ?? ''} wrongCode={details.roomCode ?? ''} onJoin={onJoin} controllerActive={controllerActive} /> : null}

        <details className="yard-modal__details">
          <summary>Technical Details</summary>
          <pre>
            {details.technical}
            {details.code ? `\nCode: ${details.code}` : ''}
            {details.roomCode ? `\nRoom: ${details.roomCode}` : ''}
          </pre>
          <button type="button" className="yard-modal__copy" onClick={copyDetails}>
            {copied ? 'Copied!' : 'Copy error'}
          </button>
        </details>

        <div className="yard-modal__actions">
          <button type="button" data-controller-back className="yard-button" onClick={onDismiss}>Dismiss</button>
          {details.hideRetry ? null : (
            <button type="button" data-controller-default={details.kind === 'room-full' ? undefined : true}
              className={details.isServerError || details.kind === 'room-full' ? 'yard-button' : 'yard-button yard-button--primary'} onClick={onRetry}>Retry</button>
          )}
          <button type="button" data-controller-default={(details.hideRetry && !notFound) || details.kind === 'room-full' ? true : undefined}
            className={notFound || (!details.hideRetry && !details.isServerError && details.kind !== 'room-full') ? 'yard-button' : 'yard-button yard-button--primary'} onClick={onNewRoom}>New room</button>
        </div>
      </div>
    </div>
  );
}
