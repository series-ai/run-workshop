import { useRef, useState } from 'react';
import { ROOM_CODE_PATTERN, roomCodeFromText } from './roomCodeText';

type PasteStatus = 'ready' | 'manual' | 'no-code';

/** On-screen A–Z/0–9 keypad so a controller can enter or fix a room code. */
export function RoomCodeKeypad({ code, disabled = false, canJoin, onChange, onJoin, onBack }: {
  readonly code: string;
  readonly disabled?: boolean;
  readonly canJoin: boolean;
  readonly onChange: (code: string) => void;
  readonly onJoin: () => void;
  readonly onBack: () => void;
}) {
  return (
    <div className="yard-controller-keypad" data-controller-keypad role="dialog" aria-modal="true" aria-label="Room code keypad">
      <div className="yard-plate yard-controller-keypad__card">
        <h2>Room code</h2>
        <output aria-label="Entered room code">{code.padEnd(6, '·')}</output>
        <div className="yard-controller-keypad__keys">
          {[...'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'].map((character, index) => <button type="button" key={character}
            data-controller-default={index === 0 ? '' : undefined} className="yard-button" disabled={disabled}
            onClick={() => { if (code.length < 6) onChange(code + character); }}>{character}</button>)}
        </div>
        <div className="yard-gate__row">
          <button type="button" className="yard-button" disabled={disabled} onClick={() => onChange(code.slice(0, -1))}>Delete</button>
          <button type="button" className="yard-button" disabled={disabled} onClick={() => onChange('')}>Clear</button>
        </div>
        <button type="button" className="yard-button yard-button--primary" disabled={disabled || !canJoin} onClick={onJoin}>Join</button>
        <button type="button" className="yard-button" data-controller-back onClick={onBack}>Back</button>
        <small>Dpad Navigate · A Select · B Back</small>
      </div>
    </div>
  );
}

/** The Paste button needs the async clipboard API; without it, keyboard paste still works. */
function canReadClipboard(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.clipboard?.readText === 'function';
}

/** Room codes remain selectable when clipboard access is unavailable. */
export function RoomControls({ roomCode = null, disabled = false, onJoin, controllerActive = false }: {
  readonly roomCode?: string | null;
  readonly disabled?: boolean;
  readonly onJoin: (code: string) => void;
  readonly controllerActive?: boolean;
}) {
  const [code, setCode] = useState('');
  const [copyStatus, setCopyStatus] = useState<'ready' | 'copied' | 'manual'>('ready');
  const [pasteStatus, setPasteStatus] = useState<PasteStatus>('ready');
  const [keypad, setKeypad] = useState(false);
  const ownCode = useRef<HTMLInputElement>(null);
  const joinCode = useRef<HTMLInputElement>(null);
  const normalized = code.trim().toUpperCase();
  const canJoin = !disabled && ROOM_CODE_PATTERN.test(normalized) && normalized !== roomCode;

  /** Fills the field only: Join stays a separate click, so it can still capture the mouse. */
  async function pasteCode() {
    let text: string;
    try {
      text = await navigator.clipboard.readText();
    } catch {
      setPasteStatus('manual');
      joinCode.current?.focus();
      return;
    }
    const pasted = roomCodeFromText(text);
    setPasteStatus(pasted ? 'ready' : 'no-code');
    if (pasted) setCode(pasted);
    joinCode.current?.focus();
  }

  async function copyCode() {
    if (!roomCode) return;
    try {
      await navigator.clipboard.writeText(roomCode);
      setCopyStatus('copied');
    } catch {
      ownCode.current?.focus();
      ownCode.current?.select();
      setCopyStatus('manual');
    }
  }

  return (
    <section className="yard-room-controls" aria-label="Room">
      {roomCode ? (
        <div className="yard-room-controls__group">
          <label htmlFor="yard-own-room">Your room code</label>
          <div className="yard-gate__row">
            <input id="yard-own-room" ref={ownCode} className="yard-input yard-room-code" value={roomCode} readOnly
              onFocus={(event) => event.currentTarget.select()} />
            <button type="button" className="yard-button" onClick={() => { void copyCode(); }} disabled={disabled}>
              {copyStatus === 'copied' ? 'Copied' : 'Copy code'}
            </button>
          </div>
          <small role="status">{copyStatus === 'manual' ? 'Select and copy the code. Clipboard access is unavailable.' : 'Share this code so others can join.'}</small>
        </div>
      ) : null}
      <form className="yard-room-controls__group" onSubmit={(event) => {
        event.preventDefault();
        if (canJoin) onJoin(normalized);
      }}>
        <label htmlFor="yard-join-room">{roomCode ? 'Join another room' : 'Join a room'}</label>
        <div className="yard-gate__row">
          <input id="yard-join-room" ref={joinCode} className="yard-input" value={code} disabled={disabled}
            onClick={() => { if (controllerActive) setKeypad(true); }}
            onChange={(event) => { setPasteStatus('ready'); setCode(event.target.value.toUpperCase().replace(/\s/g, '')); }}
            onPaste={(event) => {
              const pastedCode = roomCodeFromText(event.clipboardData.getData('text/plain'));
              if (!pastedCode) return;
              event.preventDefault();
              setPasteStatus('ready');
              setCode(pastedCode);
            }}
            placeholder="ROOM CODE" autoComplete="off" autoCapitalize="characters" spellCheck={false} />
          {!controllerActive && canReadClipboard() ? (
            <button type="button" className="yard-button" disabled={disabled} onClick={() => { void pasteCode(); }}>Paste</button>
          ) : null}
          <button type="submit" className="yard-button" disabled={!canJoin}>Join</button>
        </div>
        {normalized.length > 6 || (normalized.length === 6 && !ROOM_CODE_PATTERN.test(normalized))
          ? <small role="status">A room code has 6 letters or digits.</small> : null}
        {pasteStatus !== 'ready' ? (
          <small role="status">
            {pasteStatus === 'manual'
              ? 'Clipboard access is unavailable. Paste into the field with Ctrl+V or ⌘V.'
              : 'The clipboard has no room code or room link.'}
          </small>
        ) : null}
        {controllerActive ? <button type="button" className="yard-button" disabled={disabled} onClick={() => setKeypad(true)}>Enter code</button> : null}
      </form>
      {keypad ? <RoomCodeKeypad code={normalized} disabled={disabled}
        canJoin={ROOM_CODE_PATTERN.test(normalized) && normalized !== roomCode}
        onChange={setCode}
        onJoin={() => { setKeypad(false); onJoin(normalized); }}
        onBack={() => setKeypad(false)} /> : null}
    </section>
  );
}
