import React, { useEffect, useId, useRef, useState } from "react";
import { Button } from "./ui.jsx";
import { Icon } from "./Icon.jsx";

export function MultiFilter({
  label,
  options,
  values,
  onChange,
  disabled,
  emptyLabel = "Semua",
}) {
  const ref = useRef(null);
  const summary = useRef(null);
  const optionsId = useId();
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    const close = (event) => {
      if (event.key === "Escape") {
        if (ref.current?.open) {
          event.stopPropagation();
          ref.current.open = false;
          summary.current?.focus();
        }
      } else if (ref.current && !ref.current.contains(event.target))
        ref.current.open = false;
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, []);
  return (
    <div className="field ops-multi-field">
      <span className="ops-field-label">{label}</span>
      <details
        ref={ref}
        className="ops-multi"
        onToggle={(event) => setExpanded(event.currentTarget.open)}
      >
        <summary
          ref={summary}
          role="button"
          aria-expanded={expanded}
          aria-label={label}
          aria-controls={optionsId}
          aria-disabled={disabled || undefined}
          onClick={(event) => {
            if (disabled) event.preventDefault();
          }}
        >
          <span>{values.length ? values.join(", ") : emptyLabel}</span>
          <Icon name="down" size={16} />
        </summary>
        <div className="ops-multi-popup" id={optionsId}>
          <div
            className="ops-multi-options"
            role="group"
            aria-label={`Pilihan ${label}`}
          >
            {options.map((option) => {
              const value = option.value ?? option;
              return (
                <label className="check" key={value}>
                  <input
                    type="checkbox"
                    checked={values.includes(value)}
                    disabled={disabled}
                    onChange={(event) =>
                      onChange(
                        event.target.checked
                          ? [...values, value]
                          : values.filter((item) => item !== value),
                      )
                    }
                  />
                  {option.label ?? value}
                </label>
              );
            })}
          </div>
          <div className="ops-multi-footer">
            <Button
              disabled={disabled}
              onClick={() =>
                onChange(
                  values.length === options.length
                    ? []
                    : options.map((option) => option.value ?? option),
                )
              }
            >
              {values.length === options.length
                ? "Clear selection"
                : "Select all"}
            </Button>
            <Button
              onClick={() => {
                ref.current.open = false;
                summary.current?.focus();
              }}
            >
              OK
            </Button>
          </div>
        </div>
      </details>
    </div>
  );
}

export function RowMenu({ label, items, disabled }) {
  const id = useId();
  const popup = useRef(null);
  const buttonRefs = useRef([]);
  const [position, setPosition] = useState({ left: 0, top: 0 });
  const [expanded, setExpanded] = useState(false);
  return (
    <>
      <Button
        disabled={disabled}
        popoverTarget={id}
        aria-label={label}
        aria-haspopup="menu"
        aria-controls={id}
        aria-expanded={expanded}
        onClick={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          setPosition({
            left: Math.max(8, Math.min(rect.left, window.innerWidth - 200)),
            top: Math.max(
              8,
              Math.min(rect.bottom + 4, window.innerHeight - 260),
            ),
          });
        }}
      >
        Aksi <Icon name="down" size={14} />
      </Button>
      <div
        id={id}
        ref={popup}
        popover="auto"
        role="menu"
        aria-label={label}
        className="ops-row-menu"
        style={position}
        onToggle={(event) => {
          setExpanded(event.newState === "open");
          if (event.newState === "open")
            buttonRefs.current
              .find((button) => button && !button.disabled)
              ?.focus();
        }}
        onKeyDown={(event) => {
          const move =
            event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
          if (!move && !["Home", "End"].includes(event.key)) return;
          event.preventDefault();
          const buttons = buttonRefs.current.filter(
            (button) => button && !button.disabled,
          );
          const index = buttons.indexOf(document.activeElement);
          buttons[
            event.key === "Home"
              ? 0
              : event.key === "End"
                ? buttons.length - 1
                : (index + move + buttons.length) % buttons.length
          ]?.focus();
        }}
      >
        {items.filter(Boolean).map((item, index) => (
          <Button
            ref={(element) => {
              buttonRefs.current[index] = element;
            }}
            key={item.label}
            role="menuitem"
            disabled={item.disabled}
            variant={item.danger ? "danger" : ""}
            onClick={() => {
              popup.current.hidePopover();
              item.onSelect();
            }}
          >
            {item.label}
          </Button>
        ))}
      </div>
    </>
  );
}

export function PropertyTable({ sections }) {
  return (
    <div
      className="table-scroll ops-property-scroll"
      role="region"
      tabIndex={0}
      aria-label="Property dan value"
    >
      <table className="ops-properties">
        <thead>
          <tr>
            <th>Property</th>
            <th>Value</th>
          </tr>
        </thead>
        {sections.map((section) => (
          <tbody key={section.title}>
            <tr className="ops-property-group">
              <th colSpan={2}>{section.title}</th>
            </tr>
            {section.entries.map(([label, value], index) => (
              <tr key={`${label}:${index}`}>
                <th scope="row">{label}</th>
                <td>{value ?? ""}</td>
              </tr>
            ))}
          </tbody>
        ))}
      </table>
    </div>
  );
}
