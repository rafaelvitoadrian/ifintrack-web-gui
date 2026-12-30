import React, { useState } from "react";
import { API } from "../services/api.js";
import { useResource } from "../hooks/useResource.js";
import { roleId } from "../utils/users.js";
import { Button, DataTable, Field, Resource } from "./ui.jsx";

export function RoleSearch({
  selected,
  onChange,
  disabled = false,
  all = false,
}) {
  const [input, setInput] = useState("");
  const [query, setQuery] = useState("");
  const resource = useResource(
    (signal) =>
      all
        ? API.getAllUserRoles({ signal })
        : API.getUserRoles(query, { signal }),
    [all ? null : query],
    all || !!query,
  );
  const toggle = (role) =>
    onChange(
      selected.some((item) => roleId(item) === roleId(role))
        ? selected.filter((item) => roleId(item) !== roleId(role))
        : [...selected, role],
    );
  return (
    <section className="stack" aria-label="Pilih user roles">
      <div className="toolbar">
        <Field label="Cari short name role">
          <input
            value={input}
            disabled={disabled}
            placeholder="Contoh: Ac_Op"
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                if (input.trim() && !disabled)
                  input.trim() === query
                    ? resource.reload()
                    : setQuery(input.trim());
              }
            }}
          />
        </Field>
        <Button
          disabled={disabled || (!all && !input.trim()) || resource.loading}
          onClick={() =>
            input.trim() === query ? resource.reload() : setQuery(input.trim())
          }
        >
          Cari role
        </Button>
      </div>
      <small className="muted">
        {selected.length} role dipilih. Centang role yang akan ditugaskan ke
        permission profile.
      </small>
      {selected.length > 0 && (
        <div className="role-selection" aria-label="Role terpilih">
          {selected.map((role) => (
            <span key={roleId(role)}>
              {role.shortname}
              <Button
                icon="close"
                variant="quiet"
                disabled={disabled}
                aria-label={`Lepas role ${role.shortname}`}
                onClick={() => toggle(role)}
              />
            </span>
          ))}
        </div>
      )}
      {(all || query) && (
        <Resource resource={resource}>
          <DataTable
            rows={(resource.data || []).filter(
              (role) =>
                !all ||
                `${role.shortname} ${role.name}`
                  .toLowerCase()
                  .includes(query.toLowerCase()),
            )}
            rowKey={roleId}
            columns={[
              {
                key: "include",
                label: "Pilih",
                render: (role) => (
                  <input
                    type="checkbox"
                    aria-label={`Pilih role ${role.shortname}`}
                    checked={selected.some(
                      (item) => roleId(item) === roleId(role),
                    )}
                    disabled={
                      disabled ||
                      !roleId(role) ||
                      role.activationStatus !== "Active"
                    }
                    onChange={() => toggle(role)}
                  />
                ),
              },
              ...(all
                ? [
                    {
                      key: "name",
                      label: "Role",
                      render: (role) => role.name || role.shortname,
                    },
                  ]
                : [
                    { key: "shortname", label: "Short name" },
                    { key: "name", label: "Nama" },
                    { key: "activationStatus", label: "Status" },
                  ]),
            ]}
          />
        </Resource>
      )}
    </section>
  );
}
