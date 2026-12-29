import test from "node:test";
import assert from "node:assert/strict";
import {
  auditTimestamp,
  auditEvent,
  auditRows,
  auditVersion,
  filterAuditEvents,
  filterAuditEntries,
  auditDataText,
  auditEventsQuery,
  auditEnumValues,
  normalizeAuditEvent,
  redactAuditValue,
} from "../src/utils/audit.js";
import { scheduleDate, scheduleTimeline } from "../src/utils/schedule.js";
import { API } from "../src/services/api.js";

test("audit search preserves every required blank param, enum lists, offset dates and limits", () => {
  const query = auditEventsQuery();
  for (const name of [
    "eventId",
    "userId",
    "from",
    "to",
    "participantMainId",
    "eventName",
    "limit",
    "entryData",
    "entityType",
    "entryBusinessId",
    "eventType",
    "entryName",
  ])
    assert.ok(query.has(name), `Missing ${name}`);
  assert.equal(query.get("participantMainId"), "");
  // One value per name: the Rust service reads only the last of repeated ones.
  for (const [name, count] of [
    ["eventType", 5],
    ["entryName", 9],
  ]) {
    assert.equal(query.getAll(name).length, 1);
    assert.equal(query.get(name).split(",").length, count);
  }
  assert.equal(query.get("limit"), "100");
  const filtered = auditEventsQuery({
    eventId: " id ",
    user: "vito",
    participant: "AKN/VITO",
    from: "2026-10-21T08:00:00+07:00",
    to: "2026-10-21T09:00:00+07:00",
    eventTypes: ["WEB_REQUEST"],
    entryNames: ["CREATED", "DELETED"],
    limit: 10,
  });
  assert.equal(filtered.get("eventId"), "id");
  assert.equal(filtered.get("userId"), "vito");
  assert.equal(filtered.get("participantMainId"), "AKN/VITO");
  assert.equal(filtered.get("from"), "2026-10-21T01:00:00.000Z");
  assert.deepEqual(filtered.getAll("eventType"), ["WEB_REQUEST"]);
  assert.deepEqual(filtered.getAll("entryName"), ["CREATED,DELETED"]);
  assert.throws(() => auditEventsQuery({ from: "bad-date" }), /Tanggal/);
  assert.throws(
    () => auditEventsQuery({ from: "2026-10-22", to: "2026-10-21" }),
    /From/,
  );
  assert.throws(() => auditEventsQuery({ limit: 100001 }), /Limit/);
  assert.throws(
    () => auditEventsQuery({ eventTypes: ["UNKNOWN"] }),
    /tidak tersedia/,
  );
  assert.throws(() => auditEnumValues({}), /tidak valid/);
});

test("audit normalizes real event metadata without requiring or inventing entries", () => {
  const event = normalizeAuditEvent({
    id: "uuid",
    name: "/api/v2/user",
    type: "WEB_REQUEST",
    userName: "AKN/VITO",
    participantMainId: "AKN/VITO",
    timeStamp: "2026-10-21T10:00:00",
    parentId: "parent",
  });
  assert.equal(event.eventId, "uuid");
  assert.equal(event.user, "AKN/VITO");
  assert.equal(event.participant, "AKN/VITO");
  assert.equal(event.entries, undefined);
  assert.equal(normalizeAuditEvent({ id: "id" }).type, "");
  assert.throws(() => normalizeAuditEvent({}), /tidak memiliki/);
});

test("audit credentials are redacted in objects, nested JSON, Java text and repeat rendering", () => {
  const original = {
    data: '{"name":"safe","password":"test-secret","nested":{"salt":"salt-secret"}}',
    businessIdentifier:
      "UserPO[name=User,password=test-secret,pwdHash=hash-secret,salt=salt-secret]",
  };
  const safe = redactAuditValue(original);
  const rendered = JSON.stringify(safe);
  for (const secret of ["test-secret", "hash-secret", "salt-secret"])
    assert.equal(rendered.includes(secret), false);
  assert.deepEqual(redactAuditValue(safe), safe);
  assert.ok(auditDataText(safe.data).includes('"name": "safe"'));
  assert.ok(
    original.businessIdentifier.includes("test-secret"),
    "Do not mutate input",
  );
});

test("audit HTTP wrappers preserve empty query values and redact request logger responses", async () => {
  const saved = globalThis.fetch;
  const calls = [];
  const logs = [];
  const unsubscribe = API.onLog((row) => logs.push(row));
  globalThis.fetch = async (url) => {
    calls.push(new URL(url, "http://localhost"));
    return new Response(
      JSON.stringify([
        {
          name: "CREATED",
          data: "UserPO[password=secret-fixture,salt=salt-fixture]",
        },
      ]),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  };
  try {
    const result = await API.auditEvents({}, undefined, {
      host: "http://localhost:9090",
    });
    assert.equal(calls[0].searchParams.has("participantMainId"), true);
    assert.equal(calls[0].searchParams.get("eventType").split(",").length, 5);
    await API.eventEntries("id");
    assert.equal(calls[1].searchParams.get("limit"), "1000");
    assert.equal(JSON.stringify(logs).includes("secret-fixture"), false);
    assert.equal(result.text.includes("secret-fixture"), false);
  } finally {
    globalThis.fetch = saved;
    unsubscribe();
  }
});

test("audit normalizes raw/wrapped entries and never invents missing event metadata", () => {
  const rows = [
    { name: "START", timeStamp: "2026-04-21T16:23:46Z" },
    { name: "CREATED", masterId: 35, revisionId: 35 },
  ];
  assert.deepEqual(auditRows({ data: rows }), rows);
  assert.throws(() => auditRows({ message: "not entries" }), /tidak valid/);
  assert.throws(() => auditRows([null]), /tidak valid/);
  const event = auditEvent("known-id", rows);
  assert.equal(event.name, "known-id");
  assert.equal(event.type, "");
  assert.equal(event.user, "");
  assert.equal(event.timeStamp, rows[0].timeStamp);
  assert.equal(auditVersion(rows[1]), "Revision(35) of 35");
  assert.equal(auditVersion(rows[0]), "");
});

test("audit timestamps keep nanosecond precision and filters use inclusive dates and real fields", () => {
  const created = {
    name: "CREATED",
    timeStamp: "2026-04-21T23:23:47+07:00",
    nanoSecondsOnTimestamp: 73302600,
    businessIdentifier: "FirstLeg",
    entityName: "SettlementInstructionPair",
  };
  assert.match(auditTimestamp(created), /\.0733026$/);
  assert.equal(auditTimestamp({}), "");
  const filter = {
    from: "2026-04-21T23:23:47+07:00",
    to: "2026-04-21T23:23:47+07:00",
    entryNames: ["CREATED"],
    businessId: "first",
    entityType: "pair",
  };
  assert.deepEqual(filterAuditEntries([created, { name: "STOP" }], filter), [
    created,
  ]);
  assert.equal(
    filterAuditEntries([created], { businessId: "other" }).length,
    0,
  );
  const event = auditEvent("id", [created]);
  assert.equal(filterAuditEvents([event], filter).length, 1);
  assert.equal(filterAuditEvents([event], {}, "WEB_REQUEST").length, 0);
  assert.equal(filterAuditEvents([event], { user: "unknown" }).length, 0);
  assert.equal(
    auditDataText('{"text":"<script>unsafe</script>"}'),
    '{\n  "text": "<script>unsafe</script>"\n}',
  );
});

test("schedule timeline preserves UTC, excludes missing times and only draws actual dependency links", () => {
  assert.equal(
    scheduleDate("2026-10-20T01:00").toISOString(),
    "2026-10-20T01:00:00.000Z",
  );
  assert.equal(scheduleDate(""), null);
  const rows = [
    {
      id: 1,
      name: "Start",
      scheduled_time: "2026-10-20T01:00Z",
      hasdependencies: "1",
    },
    { id: 2, name: "End", scheduled_time: "2026-10-20T23:00Z" },
    { id: 3, name: "No schedule" },
  ];
  const plain = scheduleTimeline(rows);
  assert.equal(plain.points.length, 2);
  assert.equal(plain.untimed, 1);
  assert.deepEqual(
    plain.links,
    [],
    "boolean dependency indicators cannot invent an edge",
  );
  assert.ok(plain.start <= plain.points[0].date.getTime());
  assert.ok(plain.end > plain.points[1].date.getTime());
  assert.deepEqual(
    scheduleTimeline(rows, {
      2: {
        dependencies: [
          { id: 1, name: "Start" },
          { id: 99, name: "Absent" },
        ],
      },
    }).links,
    [{ from: 0, to: 1 }],
  );
  assert.deepEqual(scheduleTimeline([]).points, []);
});
