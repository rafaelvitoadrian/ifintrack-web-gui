import React, { useId, useRef, useState } from "react";
import { Button } from "./ui.jsx";
import { Icon } from "./Icon.jsx";
import { useAnchored } from "../hooks/useAnchored.js";

/** A button and the list it opens, placed inside the visible screen. */
function usePopup(options) {
  const id = useId();
  const anchor = useRef(null);
  const panel = useRef(null);
  const [open, setOpen] = useState(false);
  const place = useAnchored(anchor, panel, open, options);
  return {
    close: () => panel.current?.hidePopover(),
    anchorProps: {
      ref: anchor,
      popoverTarget: id,
      "aria-controls": id,
      "aria-expanded": open,
    },
    panelProps: (onOpen) => ({
      id,
      ref: panel,
      popover: "auto",
      onToggle: (event) => {
        const opened = event.newState === "open";
        setOpen(opened);
        if (opened) {
          place();
          onOpen?.();
        } else delete panel.current?.dataset.placed;
      },
    }),
  };
}

export function MultiFilter({
  label,
  options,
  values,
  onChange,
  disabled,
  emptyLabel = "Semua",
}) {
  const popup = usePopup();
  const all = values.length === options.length;
  return (
    <div className="field ops-multi-field">
      <span className="ops-field-label">{label}</span>
      <button
        type="button"
        className="ops-multi"
        aria-label={label}
        disabled={disabled}
        {...popup.anchorProps}
      >
        <span>{values.length ? values.join(", ") : emptyLabel}</span>
        <Icon name="down" size={16} />
      </button>
      <div className="popup ops-multi-popup" {...popup.panelProps()}>
        <div role="group" aria-label={`Pilihan ${label}`}>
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
                all ? [] : options.map((option) => option.value ?? option),
              )
            }
          >
            {all ? "Kosongkan" : "Pilih semua"}
          </Button>
          <Button onClick={popup.close}>OK</Button>
        </div>
      </div>
    </div>
  );
}

export function RowMenu({ label, items, disabled }) {
  const popup = usePopup();
  const buttonRefs = useRef([]);
  const enabled = () =>
    buttonRefs.current.filter((button) => button && !button.disabled);
  return (
    <>
      <Button
        disabled={disabled}
        aria-label={label}
        aria-haspopup="menu"
        {...popup.anchorProps}
      >
        Aksi <Icon name="down" size={14} />
      </Button>
      <div
        role="menu"
        aria-label={label}
        className="popup ops-row-menu"
        {...popup.panelProps(() => enabled()[0]?.focus())}
        onKeyDown={(event) => {
          const move =
            event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
          if (!move && !["Home", "End"].includes(event.key)) return;
          event.preventDefault();
          const buttons = enabled();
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
            variant={item.danger ? "quiet danger" : "quiet"}
            onClick={() => {
              popup.close();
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
