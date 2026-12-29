import React, { useState } from "react";
import { CFG } from "../services/config.js";
import { API } from "../services/api.js";
import { useApp } from "../store/AppProvider.jsx";
import {
  Button,
  Empty,
  CopyButton,
  KeyValues,
  Notice,
  PageHeader,
  Panel,
} from "../components/ui.jsx";
export default function ApiDocs() {
  const { session } = useApp();
  function curl(item) {
    const ds = item.path.startsWith("/dailyschedule");
    const host = API.normalizeHost(
      ds ? session.dailyScheduleHost : session.host,
    );
    const headers = API.isProxyMode() ? [`-H 'x-akun-target: ${host}'`] : [];
    if (ds)
      headers.push(
        "-H 'user: $USERNAME'",
        "-H 'roles: ADMIN:USER'",
        "-H 'filter: Participant:AKN/$USERNAME,EffectiveUserIdent:$USER_ID,EffectiveUserAccountIdent:$USER_ID,EffectivePermissionProfileIdent:$USER_ID,IsAdmin:false'",
      );
    else if (item.auth !== "public")
      headers.push('-H "Authorization: Bearer $TOKEN"');
    const url = API.isProxyMode()
      ? `${window.location.origin}/__akun${item.path}`
      : `${host}${item.path}`;
    let body = "";
    if (item.path.includes("/login"))
      body =
        " --data-urlencode 'email=EMAIL' --data-urlencode 'password=PASSWORD'";
    else if (item.path.startsWith("/fileupload")) {
      headers.push(
        `-H 'roles: ${CFG.uploadDefaultRole}'`,
        "-H 'filter: PARTICIPANT:DEFAULT_PARTICIPANT'",
      );
      body = " -F 'file=@FILE'";
    } else if (item.encoding === "form") {
      body = Object.entries(item.formExample || {})
        .map(([key, value]) => ` --data-urlencode '${key}=${value}'`)
        .join("");
    } else if (["POST", "PUT"].includes(item.method)) {
      headers.push("-H 'Content-Type: application/json'");
      body = ` -d '${item.example || "{}"}'`;
    }
    return `curl -i -X ${item.method} '${url}' ${headers.join(" ")}${body}`;
  }
  const [query, setQuery] = useState("");
  const [method, setMethod] = useState("");
  const methods = [
    ...new Set(
      CFG.apiDocs.flatMap((group) => group.items.map((item) => item.method)),
    ),
  ];
  const groups = CFG.apiDocs
    .map((group) => ({
      ...group,
      items: group.items.filter(
        (item) =>
          (!method || item.method === method) &&
          [group.group, item.path, item.desc]
            .join(" ")
            .toLowerCase()
            .includes(query.trim().toLowerCase()),
      ),
    }))
    .filter((group) => group.items.length);
  const total = CFG.apiDocs.reduce((sum, group) => sum + group.items.length, 0);
  return (
    <>
      <PageHeader
        title="Dokumentasi API"
        subtitle={`${total} endpoint yang digunakan IFINTRACK`}
      />
      <div className="toolbar api-search">
        <input
          aria-label="Cari endpoint"
          type="search"
          placeholder="Cari alamat, fungsi, atau grup…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <select
          aria-label="Metode HTTP"
          value={method}
          onChange={(e) => setMethod(e.target.value)}
        >
          <option value="">Semua metode</option>
          {methods.map((item) => (
            <option key={item}>{item}</option>
          ))}
        </select>
        <span role="status" className="result-count">
          {groups.reduce((n, g) => n + g.items.length, 0)} hasil
        </span>
        {(query || method) && (
          <Button
            onClick={() => {
              setQuery("");
              setMethod("");
            }}
          >
            Hapus filter
          </Button>
        )}
      </div>
      <Notice>
        {API.isProxyMode()
          ? "Mode proxy: browser → /__akun → host API pilihan."
          : "Mode direct: backend harus mengizinkan CORS."}{" "}
        Sesuaikan parameter contoh sebelum menjalankan curl.
      </Notice>
      {!groups.length && <Empty>Tidak ada endpoint yang cocok.</Empty>}
      {groups.map((group) => (
        <Panel key={group.group} title={group.group}>
          <div className="panel-body stack">
            {group.items.map((item) => (
              <details className="endpoint" key={`${item.method}:${item.path}`}>
                <summary>
                  <strong data-method={item.method}>{item.method}</strong>
                  <code>{item.path}</code>
                  <span className="muted">{item.auth}</span>
                </summary>
                <div className="endpoint-detail">
                  <CopyButton value={curl(item)}>Salin curl</CopyButton>
                  <p>{item.desc}</p>
                  <KeyValues
                    entries={[
                      ["Params", item.params],
                      ["Returns", item.returns],
                      item.note && ["Catatan", item.note],
                    ]}
                  />
                  {CFG.development && item.example && (
                    <details>
                      <summary>Contoh body</summary>
                      <pre className="json">{item.example}</pre>
                    </details>
                  )}
                </div>
              </details>
            ))}
          </div>
        </Panel>
      ))}
      <details className="technical">
        <summary>Catatan backend</summary>
        <ul className="panel-body notes-list">
          {Object.entries(CFG.notes).map(([key, note]) => (
            <li key={key}>{note}</li>
          ))}
        </ul>
      </details>
    </>
  );
}
