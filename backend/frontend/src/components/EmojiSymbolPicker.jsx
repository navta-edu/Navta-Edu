import { useId, useState } from 'react';

const palettes = {
  Emoji: [
    ['😀', 'smile'], ['🙂', 'slight smile'], ['😂', 'laugh'], ['😊', 'happy'], ['🤔', 'thinking'],
    ['👍', 'thumbs up'], ['👎', 'thumbs down'], ['👏', 'clap'], ['🙌', 'celebrate'], ['🙏', 'thanks'],
    ['❤️', 'heart'], ['✅', 'done'], ['❌', 'cross'], ['⚠️', 'warning'], ['🐛', 'bug'],
    ['📌', 'pin'], ['📚', 'books'], ['📝', 'note'], ['🔍', 'search'], ['💡', 'idea'],
    ['🚀', 'rocket'], ['🎉', 'celebration'], ['💬', 'chat'], ['⏳', 'waiting'], ['🔧', 'fix'],
  ],
  Symbols: [
    ['→', 'right arrow'], ['←', 'left arrow'], ['↔', 'both directions'], ['⇒', 'implies'], ['⇌', 'equilibrium'],
    ['✓', 'check'], ['✗', 'cross mark'], ['•', 'bullet'], ['₹', 'rupee'], ['©', 'copyright'],
    ['±', 'plus or minus'], ['×', 'multiply'], ['÷', 'divide'], ['≠', 'not equal'], ['≈', 'approximately'],
    ['≤', 'less than or equal'], ['≥', 'greater than or equal'], ['∞', 'infinity'], ['√', 'square root'], ['°', 'degree'],
    ['π', 'pi'], ['α', 'alpha'], ['β', 'beta'], ['Δ', 'delta'], ['Ω', 'omega'],
    ['²', 'squared'], ['³', 'cubed'], ['₁', 'subscript one'], ['₂', 'subscript two'], ['₃', 'subscript three'],
  ],
};

export default function EmojiSymbolPicker({ onInsert, disabled = false }) {
  const [open, setOpen] = useState(false);
  const [palette, setPalette] = useState('Emoji');
  const id = useId();
  return <div className="team-chat-picker" onKeyDown={event => {
    if (event.key === 'Escape') setOpen(false);
  }}>
    <button type="button" className="team-chat-secondary" disabled={disabled} aria-expanded={open}
      aria-controls={id} onMouseDown={event => event.preventDefault()} onClick={() => setOpen(value => !value)}>
      <span aria-hidden="true">🙂 Ω</span> Emoji &amp; symbols
    </button>
    {open && <div id={id} className="team-chat-palette" role="group" aria-label="Emoji and symbol picker">
      <div className="team-chat-actions" role="tablist" aria-label="Character category">
        {Object.keys(palettes).map(name => <button type="button" key={name} role="tab" aria-selected={palette === name}
          aria-controls={`${id}-characters`} className={palette === name ? '' : 'team-chat-secondary'}
          onMouseDown={event => event.preventDefault()} onClick={() => setPalette(name)}>{name}</button>)}
        <button type="button" className="team-chat-secondary" aria-label="Close emoji and symbol picker" onClick={() => setOpen(false)}>Close</button>
      </div>
      <div className="team-chat-characters" role="tabpanel" id={`${id}-characters`} aria-label={palette}>
        {palettes[palette].map(([symbol, name]) => <button key={name} type="button" disabled={disabled}
          title={name} aria-label={`Insert ${name} ${symbol}`} onMouseDown={event => event.preventDefault()}
          onClick={() => onInsert(symbol)}>{symbol}</button>)}
      </div>
    </div>}
  </div>;
}
