import React, { useState } from "react";
import { useApp } from "../store/AppProvider.jsx";
import { Icon } from "./Icon.jsx";
import { fmtMoney } from "../utils/format.js";
import { CFG } from "../services/config.js";
import { Button, Empty, RefreshButton, Resource, useDialogs } from "./ui.jsx";
export function AccountPicker() {
  const { account } = useApp();
  const dialogs = useDialogs();
  return (
    <Button
      className="account-trigger"
      aria-haspopup="dialog"
      onClick={() =>
        dialogs.open({
          title: "Pilih kantong untuk tab ini",
          render: (close) => <AccountOptions close={close} />,
        })
      }
    >
      <Icon name="akun" size={18} />
      <strong>{account?.name || "Pilih kantong"}</strong>
      <span className="money">{account?.accountNumber || "Belum dipilih"}</span>
      <Icon name="down" size={16} />
    </Button>
  );
}
function AccountOptions({ close }) {
  const { accounts, account, selectAccount, go } = useApp();
  const [query, setQuery] = useState("");
  const rows = (accounts.data || []).filter((row) =>
    [row.name, row.accountNumber, row.id, row.description]
      .join(" ")
      .toLowerCase()
      .includes(query.toLowerCase()),
  );
  const groups = new Map();
  rows.forEach((row) => {
    const name = row.name || "(tanpa nama)";
    groups.set(name, [...(groups.get(name) || []), row]);
  });
  return (
    <div className="stack">
      <div className="account-search">
        <input
          type="search"
          autoFocus
          aria-label="Cari kantong"
          placeholder="Nama atau nomor kantong…"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <RefreshButton label="Muat ulang kantong" onClick={accounts.reload} />
      </div>
      <Resource resource={accounts}>
        {[...groups].map(([name, group]) => (
          <section key={name} className="account-group">
            <h3>
              {name} <span className="muted">({group.length})</span>
            </h3>
            {group.map((row) => (
              <button
                className="account-option"
                key={row.id}
                aria-pressed={Number(account?.id) === Number(row.id)}
                onClick={() => {
                  selectAccount(row.id);
                  close();
                }}
              >
                <span>
                  <strong>{row.accountNumber || "Tanpa nomor"}</strong>
                  <small>
                    {CFG.development ? `ID #${row.id} · ` : ""}
                    {row.description || name}
                  </small>
                </span>
                <span className="money">{fmtMoney(row.saldo)}</span>
              </button>
            ))}
          </section>
        ))}
        {!rows.length && <Empty>Tidak ada kantong yang cocok.</Empty>}
      </Resource>
      <Button
        permission="akun"
        onClick={() => {
          close();
          go("akun");
        }}
      >
        Kelola kantong
      </Button>
    </div>
  );
}
