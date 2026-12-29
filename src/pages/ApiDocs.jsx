import React from "react";
import { CFG } from "../services/config.js";
import { API } from "../services/api.js";
import { useApp } from "../store/AppProvider.jsx";
import {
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
  const total = CFG.apiDocs.reduce((sum, group) => sum + group.items.length, 0);
  return (
    <>
      <PageHeader
        title="Dokumentasi API"
        subtitle={`${total} endpoint · kontrak service yang digunakan aplikasi`}
      />
      <Notice>
        {API.isProxyMode()
          ? "Mode proxy: browser → /__akun → host API pilihan."
          : "Mode direct: backend harus mengizinkan CORS."}{" "}
        Contoh curl memakai placeholder; isi parameter dan kredensial sendiri.
      </Notice>
      {CFG.apiDocs.map((group) => (
        <Panel key={group.group} title={group.group}>
          <div className="panel-body stack">
            {group.items.map((item) => (
              <article className="endpoint" key={`${item.method}:${item.path}`}>
                <div className="toolbar">
                  <strong className="amber">{item.method}</strong>
                  <code>{item.path}</code>
                  <span className="muted">{item.auth}</span>
                  <CopyButton value={curl(item)}>Salin curl</CopyButton>
                </div>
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
              </article>
            ))}
          </div>
        </Panel>
      ))}
      <Panel title="Catatan backend">
        <ul className="panel-body notes-list">
          {Object.entries(CFG.notes).map(([key, note]) => (
            <li key={key}>{note}</li>
          ))}
        </ul>
      </Panel>
    </>
  );
}
