import { useRef, useState } from "react";

// Keep the original equation for editing and saving. A textarea cannot render
// equations, so imported formula text opens in the same preview students see.
const containsMath = value => /\$|\\(?:[A-Za-z]+|[()[\]%])|[_^]\{[^}]+\}/.test(String(value ?? ""));

export default function MathTextField({ renderText, multiline = true, value = "", onFocus, onBlur, onChange, ...props }) {
  // Source editing belongs to the value the user chose to edit. When a new
  // import replaces it, reopen the formatted view instead of carrying a
  // previously focused textarea's source mode over to the new question.
  const [editingValue, setEditingValue] = useState(null);
  if (editingValue !== null && editingValue !== value) setEditingValue(null);
  const editing = editingValue !== null && editingValue === value;
  const field = useRef(null);
  const formatted = Boolean(renderText && containsMath(value));
  const preview = formatted && !editing;
  const Input = multiline ? "textarea" : "input";

  function edit() {
    setEditingValue(value);
    requestAnimationFrame(() => field.current?.focus());
  }

  return (
    <span className="block min-w-0">
      <Input
        {...props}
        ref={field}
        value={value}
        hidden={preview}
        style={preview ? { ...props.style, display: "none" } : props.style}
        onFocus={event => {
          // Focusing a label or a hidden source field must not reveal codes.
          // Mathematical source is opened explicitly with the edit button.
          if (!formatted || editing) setEditingValue(value);
          onFocus?.(event);
        }}
        onChange={event => {
          setEditingValue(event.target.value);
          onChange?.(event);
        }}
        onBlur={event => {
          setEditingValue(null);
          onBlur?.(event);
        }}
      />
      {formatted && (
        <>
        {editing && <span className="mb-1 mt-2 block text-xs font-semibold">Formatted preview</span>}
        <span
          className={props.className}
          role="region"
          aria-label="Formatted text"
          style={{ display: "block", minHeight: multiline ? "6rem" : "2.75rem", height: "auto", whiteSpace: "pre-wrap", overflowX: "auto" }}
        >
          {renderText(value)}
        </span>
        </>
      )}
      {formatted && (
        <button
          type="button"
          className="mt-1 block text-sm font-medium text-sky-700 underline dark:text-sky-300"
          onMouseDown={event => event.preventDefault()}
          onClick={() => preview ? edit() : setEditingValue(null)}
          disabled={props.disabled || props.readOnly}
        >
          {preview ? "Edit text / formula" : "Show formatted text"}
        </button>
      )}
    </span>
  );
}
