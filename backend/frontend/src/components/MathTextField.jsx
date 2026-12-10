import { useRef, useState } from "react";

// Keep the original equation for editing and saving. A textarea cannot render
// equations, so imported formula text opens in the same preview students see.
const containsMath = value => /\$|\\(?:[A-Za-z]+|[()[\]%])|[_^]\{[^}]+\}/.test(String(value ?? ""));

export default function MathTextField({ renderText, multiline = true, value = "", onFocus, onBlur, ...props }) {
  const [editing, setEditing] = useState(false);
  const field = useRef(null);
  const preview = Boolean(renderText && containsMath(value) && !editing);
  const Input = multiline ? "textarea" : "input";

  function edit() {
    setEditing(true);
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
          setEditing(true);
          onFocus?.(event);
        }}
        onBlur={event => {
          setEditing(false);
          onBlur?.(event);
        }}
      />
      {preview && (
        <span
          className={props.className}
          role="region"
          aria-label="Formatted text"
          style={{ display: "block", minHeight: multiline ? "6rem" : "2.75rem", height: "auto", whiteSpace: "pre-wrap", overflowX: "auto" }}
        >
          {renderText(value)}
        </span>
      )}
      {renderText && containsMath(value) && (
        <button
          type="button"
          className="mt-1 block text-sm font-medium text-sky-700 underline dark:text-sky-300"
          onMouseDown={event => event.preventDefault()}
          onClick={() => preview ? edit() : setEditing(false)}
          disabled={props.disabled || props.readOnly}
        >
          {preview ? "Edit text / formula" : "Show formatted text"}
        </button>
      )}
    </span>
  );
}
