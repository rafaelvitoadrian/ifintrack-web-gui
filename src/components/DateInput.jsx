import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import { DayPicker } from "react-day-picker";
import { id as localeId } from "react-day-picker/locale";
import "react-day-picker/style.css";

const pad = (value) => String(value).padStart(2, "0");
const dateValue = (day) =>
  `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`;
const localDay = (value) => {
  const match = String(value || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return undefined;
  const day = new Date(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
    12,
  );
  return dateValue(day) === match[0] ? day : undefined;
};

function CalendarDropdown({
  options,
  components: _components,
  classNames: _classNames,
  className: _className,
  ...props
}) {
  return (
    <select {...props} className="calendar-caption-select">
      {options?.map((option) => (
        <option
          key={option.value}
          value={option.value}
          disabled={option.disabled}
        >
          {option.label}
        </option>
      ))}
    </select>
  );
}

export function DateInput({
  type = "date",
  value = "",
  onChange,
  label = "tanggal",
  disabled,
  readOnly,
  min,
  max,
  required,
  className = "",
  ...props
}) {
  const wrapper = useRef(null);
  const panel = useRef(null);
  const trigger = useRef(null);
  const popoverId = useId();
  const [open, setOpen] = useState(false);
  const selected = localDay(value);
  const today = new Date();
  const [month, setMonth] = useState(selected || today);
  const withTime = type === "datetime-local";
  const nativePopover =
    typeof HTMLElement !== "undefined" &&
    typeof HTMLElement.prototype.showPopover === "function";
  const time = String(value).split("T")[1] || "00:00";
  const close = useCallback((restoreFocus = false) => {
    if (
      typeof panel.current?.hidePopover === "function" &&
      panel.current.matches(":popover-open")
    )
      panel.current.hidePopover();
    setOpen(false);
    if (restoreFocus) trigger.current?.focus();
  }, []);
  const position = useCallback(() => {
    if (!wrapper.current || !panel.current) return;
    const rect = wrapper.current.getBoundingClientRect();
    const width = Math.min(320, window.innerWidth - 24);
    const height = panel.current.offsetHeight;
    const top =
      rect.bottom + 8 + height <= window.innerHeight - 12
        ? rect.bottom + 8
        : Math.max(12, rect.top - height - 8);
    Object.assign(panel.current.style, {
      width: width + "px",
      left:
        Math.max(12, Math.min(rect.left, window.innerWidth - width - 12)) +
        "px",
      top: top + "px",
    });
  }, []);
  useEffect(() => {
    if (!open) return;
    position();
    const frame = requestAnimationFrame(position);
    const outside = (event) => {
      if (
        !panel.current?.contains(event.target) &&
        !wrapper.current?.contains(event.target)
      )
        close();
    };
    window.addEventListener("resize", position);
    document.addEventListener("scroll", position, true);
    if (!nativePopover) document.addEventListener("pointerdown", outside);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", position);
      document.removeEventListener("scroll", position, true);
      document.removeEventListener("pointerdown", outside);
    };
  }, [open, position, close, nativePopover]);
  useEffect(() => {
    if (disabled || readOnly) close();
  }, [disabled, readOnly, close]);
  function show() {
    if (disabled || readOnly) return;
    if (open) {
      close(true);
      return;
    }
    setMonth(selected || new Date());
    if (nativePopover) panel.current.showPopover();
    setOpen(true);
  }
  function change(next) {
    onChange?.({
      target: { value: next, name: props.name },
      currentTarget: { value: next, name: props.name },
    });
  }
  function choose(day) {
    if (!day) return;
    change(dateValue(day) + (withTime ? "T" + time : ""));
    if (!withTime) close(true);
  }
  const minimum = localDay(min),
    maximum = localDay(max);
  const validToday =
    (!minimum || dateValue(today) >= dateValue(minimum)) &&
    (!maximum || dateValue(today) <= dateValue(maximum));
  return (
    <div className={`date-control ${className}`} ref={wrapper}>
      <input
        {...props}
        type={type}
        value={value}
        min={min}
        max={max}
        required={required}
        disabled={disabled}
        readOnly={readOnly}
        onChange={onChange}
        onClick={(event) => {
          if (!readOnly) {
            event.preventDefault();
            if (!open) show();
          }
        }}
        onKeyDown={(event) => {
          if (
            (event.altKey && event.key === "ArrowDown") ||
            event.key === "F4"
          ) {
            event.preventDefault();
            show();
          }
        }}
      />
      <button
        type="button"
        ref={trigger}
        className="date-trigger"
        aria-label={`Buka kalender: ${label}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={popoverId}
        disabled={disabled || readOnly}
        onClick={show}
      >
        <svg
          width="17"
          height="17"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          aria-hidden="true"
        >
          <rect x="3" y="5" width="18" height="16" rx="2" />
          <path d="M7 3v5m10-5v5M3 11h18m-12 4h2m3 0h2m-7 3h2" />
        </svg>
      </button>
      <div
        ref={panel}
        id={popoverId}
        popover={nativePopover ? "auto" : undefined}
        hidden={!nativePopover && !open}
        role="dialog"
        aria-label={`Kalender: ${label}`}
        className="date-popover"
        onToggle={(event) =>
          setOpen(
            (event.nativeEvent.newState ||
              (panel.current?.matches(":popover-open") ? "open" : "closed")) ===
              "open",
          )
        }
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            close(true);
          }
        }}
      >
        <header className="date-popover-head">
          <span>Kalender</span>
          <strong>{label}</strong>
        </header>
        {open && (
          <DayPicker
            autoFocus
            components={{ Dropdown: CalendarDropdown }}
            mode="single"
            locale={localeId}
            weekStartsOn={1}
            showOutsideDays
            fixedWeeks
            captionLayout="dropdown"
            navLayout="after"
            month={month}
            onMonthChange={setMonth}
            startMonth={
              new Date(Math.min(1900, selected?.getFullYear() || 1900), 0)
            }
            endMonth={
              new Date(
                Math.max(
                  today.getFullYear() + 50,
                  selected?.getFullYear() || 0,
                ),
                11,
              )
            }
            selected={selected}
            onSelect={choose}
            disabled={[
              ...(minimum ? [{ before: minimum }] : []),
              ...(maximum ? [{ after: maximum }] : []),
            ]}
            labels={{
              labelNext: () => "Bulan berikutnya",
              labelPrevious: () => "Bulan sebelumnya",
              labelMonthDropdown: () => "Pilih bulan",
              labelYearDropdown: () => "Pilih tahun",
            }}
          />
        )}
        {withTime && (
          <div className="date-time-row">
            <span>Waktu lokal</span>
            <select
              aria-label="Jam"
              value={time.slice(0, 2)}
              disabled={!selected}
              onChange={(event) =>
                change(
                  dateValue(selected) +
                    "T" +
                    event.target.value +
                    time.slice(2),
                )
              }
            >
              {Array.from({ length: 24 }, (_, hour) => (
                <option key={hour} value={pad(hour)}>
                  {pad(hour)}
                </option>
              ))}
            </select>
            <span aria-hidden="true">:</span>
            <select
              aria-label="Menit"
              value={time.slice(3, 5)}
              disabled={!selected}
              onChange={(event) =>
                change(
                  dateValue(selected) +
                    "T" +
                    time.slice(0, 3) +
                    event.target.value +
                    time.slice(5),
                )
              }
            >
              {Array.from({ length: 60 }, (_, minute) => (
                <option key={minute} value={pad(minute)}>
                  {pad(minute)}
                </option>
              ))}
            </select>
          </div>
        )}
        <footer className="date-popover-footer">
          <button
            type="button"
            disabled={!validToday}
            onClick={() => {
              setMonth(new Date());
              choose(new Date());
            }}
          >
            Hari ini
          </button>
          <button
            type="button"
            disabled={!value}
            onClick={() => {
              change("");
              close(true);
            }}
          >
            Kosongkan
          </button>
          {withTime && (
            <button
              className="date-done"
              type="button"
              onClick={() => close(true)}
            >
              Selesai
            </button>
          )}
        </footer>
      </div>
    </div>
  );
}
