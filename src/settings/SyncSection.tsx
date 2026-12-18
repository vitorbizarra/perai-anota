import { listen } from "@tauri-apps/api/event";
import { useCallback, useEffect, useRef, useState } from "react";

import {
  forgetDevice,
  nearbyComputers,
  pairingState,
  pairWith,
  setSyncScope,
  startPairing,
  stopPairing,
  syncInfo,
  syncWith,
  syncWorkspaces,
  type Nearby,
  type PairingState,
  type Peer,
  type SyncChoice,
  type SyncFailure,
  type SyncSummary,
} from "../api/sync";
import { relative } from "../dateFormats";
import { format, t, type MessageKey } from "../i18n";
import { translateError } from "../i18n/errors";
import { IS_MOBILE } from "../platform";
import { AlertIcon, CheckIcon, ChevronIcon, MonitorIcon, PhoneIcon, SyncIcon, TrashIcon } from "../sidebar/icons";
import { WorkspaceAvatar, workspaceLabel } from "../sidebar/WorkspaceAvatar";
import { SettingRow } from "../ui/SettingRow";
import { useConfirm } from "../ui/confirm";
import { Switch } from "../ui/Switch";

/** How often the computer checks on a pairing, and the phone on the network. */
const POLL_MS = 1500;
/** How long a pairing code works, as the computer counts it. */
const CODE_MS = 5 * 60 * 1000;
const CODE_LENGTH = 6;

type Outcome = { kind: "done" | "error"; text: string };

function lastSyncText(peer: Peer): string {
  return peer.lastSync === null ? t("syncNever") : format("syncLast", { when: relative(new Date(peer.lastSync)) });
}

function failureText(error: unknown): string {
  const failure = error as Partial<SyncFailure>;
  switch (failure?.kind) {
    case "unreachable":
      return t("syncUnreachable");
    case "notPairing":
      return t("syncNotPairing");
    case "wrongCode":
      return t("syncWrongCode");
    case "notPaired":
      return t("syncNotPaired");
    case "other":
      return format("syncFailed", { detail: failure.detail ?? "" });
    default:
      return translateError(error);
  }
}

function counted(count: number, one: MessageKey, many: MessageKey): string {
  return count === 1 ? t(one) : format(many, { count: String(count) });
}

function summaryText(summary: SyncSummary): string {
  const count = (applied: SyncSummary["received"]) => applied.pages + applied.events + applied.other;
  const received = count(summary.received);
  const sent = count(summary.sent);
  if (received === 0 && sent === 0 && summary.files === 0) return t("syncUpToDate");
  return format("syncDone", {
    received: counted(received, "syncReceivedOne", "syncReceived"),
    sent: counted(sent, "syncSentOne", "syncSent"),
  });
}

/** Paired devices, each with the time of its last sync and a way to forget it. */
function usePeers() {
  const [peers, setPeers] = useState<Peer[] | null>(null);
  const [deviceName, setDeviceName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(() => {
    syncInfo()
      .then((info) => {
        setPeers(info.peers);
        setDeviceName(info.deviceName);
      })
      .catch((e: unknown) => setError(translateError(e)));
  }, []);
  useEffect(reload, [reload]);
  const confirm = useConfirm();
  const forget = async (peer: Peer) => {
    const sure = await confirm({
      title: format("syncForgetTitle", { name: peer.name }),
      description: t("syncForgetDescription"),
      confirmLabel: t("syncForgetConfirm"),
      tone: "danger",
      confirmIcon: <TrashIcon />,
    });
    if (!sure) return;
    forgetDevice(peer.deviceId)
      .then(reload)
      .catch((e: unknown) => setError(translateError(e)));
  };
  return { peers, deviceName, error, setError, reload, forget };
}

function ForgetButton({ onForget }: { onForget: () => void }) {
  return (
    <button
      type="button"
      className="icon-button"
      onClick={onForget}
      aria-label={t("syncForget")}
      title={t("syncForget")}
    >
      <TrashIcon />
    </button>
  );
}

/** A line saying how something went: done, or failed. */
function Status({ kind, text }: Outcome) {
  return (
    <div className={`sync-status ${kind}`} role="status">
      {kind === "done" ? <CheckIcon /> : <AlertIcon />}
      <span>{text}</span>
    </div>
  );
}

/** The six digits of a pairing code, each in its box. */
function CodeBoxes({ code, active }: { code: string; active?: number }) {
  return (
    <span className="sync-code-boxes" aria-hidden>
      {Array.from({ length: CODE_LENGTH }, (_, index) => (
        <span
          key={index}
          className={`sync-code-box${index === active ? " active" : ""}${code[index] ? " filled" : ""}`}
        >
          {code[index] ?? ""}
        </span>
      ))}
    </span>
  );
}

export function SyncSection() {
  return IS_MOBILE ? <PhoneSync /> : <ComputerSync />;
}

/** Minutes and seconds, as 4:05. */
function clock(ms: number): string {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** The computer: its paired phones, and a code to pair one more. */
function ComputerSync() {
  const { peers, deviceName, error, setError, reload, forget } = usePeers();
  const [pairing, setPairing] = useState<PairingState>({ state: "idle" });
  const [expiresAt, setExpiresAt] = useState(0);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const unlisten = [listen("sync-synced", reload), listen("sync-paired", reload), listen("sync-forgotten", reload)];
    return () => unlisten.forEach((stop) => void stop.then((f) => f()));
  }, [reload]);

  // While a code shows, watch for the phone and count down; leaving the
  // section stops pairing.
  const waiting = pairing.state === "waiting";
  useEffect(() => {
    if (!waiting) return;
    const poll = setInterval(() => {
      pairingState()
        .then(setPairing)
        .catch(() => {});
    }, POLL_MS);
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      clearInterval(poll);
      clearInterval(tick);
    };
  }, [waiting]);
  useEffect(() => () => void stopPairing().catch(() => {}), []);

  const showCode = () => {
    setError(null);
    startPairing()
      .then((code) => {
        setPairing({ state: "waiting", code });
        setExpiresAt(Date.now() + CODE_MS);
        setNow(Date.now());
      })
      .catch((e: unknown) => setError(translateError(e)));
  };
  const cancel = () => {
    void stopPairing().catch(() => {});
    setPairing({ state: "idle" });
  };

  const left = expiresAt - now;
  const expired = waiting && left <= 0;

  return (
    <>
      <section className="settings-group">
        <h3>{t("syncPhonesTitle")}</h3>
        <p className="settings-description">{t("syncDescription")}</p>
        <div className="setting-rows">
          {peers?.length === 0 && (
            <SettingRow
              icon={<PhoneIcon />}
              title={t("syncNoPhones")}
              description={t("syncNoPhonesHint")}
              action={null}
            />
          )}
          {peers?.map((peer) => (
            <SettingRow
              key={peer.deviceId}
              icon={<PhoneIcon />}
              title={peer.name}
              description={lastSyncText(peer)}
              action={<ForgetButton onForget={() => void forget(peer)} />}
            />
          ))}
        </div>
      </section>

      <section className="settings-group">
        <h3>{t("syncPairTitle")}</h3>
        <ol className="sync-steps">
          <li>{t("syncStep1")}</li>
          <li>{format("syncStep2", { name: deviceName })}</li>
          <li>{t("syncStep3")}</li>
        </ol>
        {waiting ? (
          <div className="sync-code-card">
            {expired ? (
              <>
                <span className="settings-description">{t("syncCodeExpired")}</span>
                <button type="button" className="button primary" onClick={showCode}>
                  <SyncIcon />
                  {t("syncShowNewCode")}
                </button>
              </>
            ) : (
              <>
                <span className="sync-code" aria-label={pairing.code.split("").join(" ")}>
                  <CodeBoxes code={pairing.code} />
                </span>
                <span className="sync-waiting">
                  <span className="sync-spinner" aria-hidden />
                  {t("syncWaitingForPhone")}
                </span>
                <span className="sync-code-timer" aria-hidden>
                  <span style={{ width: `${(left / CODE_MS) * 100}%` }} />
                </span>
                <span className="settings-description">{format("syncCodeExpires", { time: clock(left) })}</span>
                <button type="button" className="button" onClick={cancel}>
                  {t("cancel")}
                </button>
              </>
            )}
          </div>
        ) : (
          <div className="sync-pair-actions">
            <button type="button" className="button primary" onClick={showCode}>
              <SyncIcon />
              {t("syncShowCode")}
            </button>
          </div>
        )}
        {pairing.state === "paired" && <Status kind="done" text={format("syncPairedWith", { name: pairing.name })} />}
        {pairing.state === "locked" && <Status kind="error" text={t("syncLocked")} />}
        {error && <Status kind="error" text={error} />}
        <p className="settings-description sync-footnote">{t("syncFirewallHint")}</p>
      </section>
    </>
  );
}

const PLACE_LABEL = {
  both: "syncPlaceBoth",
  computer: "syncPlaceComputer",
  phone: "syncPlacePhone",
} as const;

/** Which workspaces sync with a computer: every one, or only the new ones. */
interface Chooser {
  deviceId: string;
  /** Only workspaces never asked about, before a sync goes on. */
  onlyNew: boolean;
  choices: SyncChoice[];
  picks: boolean[];
}

function avatarOf(choice: SyncChoice) {
  return { id: choice.id, name: choice.name, icon: choice.icon, color: choice.color };
}

function ScopeChooser(props: {
  chooser: Chooser;
  computer: string;
  busy: boolean;
  onPick: (index: number, included: boolean) => void;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const { chooser, computer } = props;
  return (
    <div className="sync-choices">
      <div className="setting-row-title">
        {chooser.onlyNew ? t("syncChooseNewTitle") : format("syncChooseTitle", { name: computer })}
      </div>
      <p className="settings-description">
        {chooser.onlyNew ? format("syncChooseNewHint", { name: computer }) : t("syncChooseHint")}
      </p>
      <div className="sync-choice-list">
        {chooser.choices.map((choice, index) => (
          <div key={choice.uids.join()} className="sync-choice">
            <WorkspaceAvatar workspace={avatarOf(choice)} />
            <span className="sync-choice-text">
              <span className="sync-choice-name">{workspaceLabel(choice)}</span>
              <span className="settings-description">{t(PLACE_LABEL[choice.place])}</span>
            </span>
            <Switch
              label={workspaceLabel(choice)}
              checked={chooser.picks[index]}
              onChange={(included) => props.onPick(index, included)}
            />
          </div>
        ))}
      </div>
      <div className="sync-choices-actions">
        <button type="button" className="button" onClick={props.onCancel}>
          {t("cancel")}
        </button>
        <button type="button" className="button primary" disabled={props.busy} onClick={props.onConfirm}>
          {chooser.onlyNew ? (
            <>
              <SyncIcon />
              {t("syncContinue")}
            </>
          ) : (
            t("syncSaveChoice")
          )}
        </button>
      </div>
    </div>
  );
}

/** What the row under a paired computer says about the workspaces it syncs. */
function scopeText(choices: SyncChoice[]): string {
  if (choices.some((choice) => choice.included === null)) return t("syncScopeNew");
  const count = choices.filter((choice) => choice.included).length;
  if (count === 0) return t("syncScopeNone");
  if (count === choices.length) return t("syncScopeAll");
  return format("syncScopeSome", {
    count: String(count),
    total: String(choices.length),
  });
}

/** A paired computer: whether it is on the network, a big Sync button, and
 * what it syncs. */
function ComputerCard(props: {
  peer: Peer;
  online: boolean;
  busy: boolean;
  disabled: boolean;
  choices: SyncChoice[] | undefined;
  status: Outcome | null;
  chooser: Chooser | null;
  onSync: () => void;
  onChoose: () => void;
  onForget: () => void;
  onPick: (index: number, included: boolean) => void;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const { peer, online, busy, choices, chooser } = props;
  const included = choices?.filter((choice) => choice.included) ?? [];
  return (
    <div className={`sync-device${online ? " online" : ""}`}>
      <div className="sync-device-head">
        <span className="icon-tile sync-device-icon">
          <MonitorIcon />
          <span className="sync-dot" aria-hidden />
        </span>
        <div className="setting-row-text">
          <div className="setting-row-title">{peer.name}</div>
          <div className="settings-description">
            {online ? t("syncOnline") : t("syncAway")} · {lastSyncText(peer)}
          </div>
        </div>
        <ForgetButton onForget={props.onForget} />
      </div>
      <button
        type="button"
        className={`button primary sync-device-button${busy ? " busy" : ""}`}
        disabled={!online || props.disabled}
        onClick={props.onSync}
      >
        <SyncIcon />
        {busy ? t("syncSyncing") : t("syncNow")}
      </button>
      {props.status && <Status kind={props.status.kind} text={props.status.text} />}
      {online && choices && !chooser && (
        <button
          type="button"
          className="sync-scope"
          disabled={props.disabled}
          onClick={props.onChoose}
          title={t("syncChooseWorkspaces")}
        >
          {included.length > 0 && (
            <span className="sync-scope-avatars">
              {included.slice(0, 3).map((choice) => (
                <WorkspaceAvatar key={choice.uids.join()} workspace={avatarOf(choice)} />
              ))}
            </span>
          )}
          <span className="sync-scope-text">{scopeText(choices)}</span>
          <ChevronIcon expanded={false} />
        </button>
      )}
      {chooser && (
        <ScopeChooser
          chooser={chooser}
          computer={peer.name}
          busy={props.disabled}
          onPick={props.onPick}
          onConfirm={props.onConfirm}
          onCancel={props.onCancel}
        />
      )}
    </div>
  );
}

/** The field for a pairing code: one input, drawn as six boxes. */
function CodeField(props: { busy: boolean; onSubmit: (code: string) => void }) {
  const [code, setCode] = useState("");
  const input = useRef<HTMLInputElement>(null);
  return (
    <form
      className="sync-code-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (code.length === CODE_LENGTH) props.onSubmit(code);
      }}
    >
      <label className="settings-description" htmlFor="sync-code">
        {t("syncEnterCode")}
      </label>
      <span className="sync-code-field" onClick={() => input.current?.focus()}>
        <input
          ref={input}
          id="sync-code"
          className="sync-code-input"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={CODE_LENGTH}
          autoFocus
          // The keyboard opening would cover the boxes: bring them to the middle.
          onFocus={(event) => {
            const form = event.currentTarget.form;
            setTimeout(() => form?.scrollIntoView({ block: "center", behavior: "smooth" }), 300);
          }}
          value={code}
          onChange={(event) => {
            const next = event.target.value.replace(/\D/g, "").slice(0, CODE_LENGTH);
            setCode(next);
            // The last digit pairs right away, as code fields usually do.
            if (next.length === CODE_LENGTH && next !== code && !props.busy) props.onSubmit(next);
          }}
        />
        <CodeBoxes code={code} active={Math.min(code.length, CODE_LENGTH - 1)} />
      </span>
      <button type="submit" className="button primary" disabled={code.length !== CODE_LENGTH || props.busy}>
        {props.busy ? t("syncPairing") : t("syncPair")}
      </button>
    </form>
  );
}

/** The phone: the computers on the network, to pair with and sync. */
function PhoneSync() {
  const { peers, error, setError, reload, forget } = usePeers();
  const [nearby, setNearby] = useState<Nearby[]>([]);
  const [pairingId, setPairingId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [status, setStatus] = useState<(Outcome & { deviceId: string }) | null>(null);
  const [chooser, setChooser] = useState<Chooser | null>(null);
  const [choices, setChoices] = useState<Record<string, SyncChoice[]>>({});

  useEffect(() => {
    const look = () =>
      nearbyComputers()
        .then(setNearby)
        .catch((e: unknown) => setError(translateError(e)));
    look();
    const timer = setInterval(look, POLL_MS);
    return () => clearInterval(timer);
  }, [setError]);

  const loadChoices = useCallback(
    (deviceId: string) =>
      syncWorkspaces(deviceId).then((list) => {
        setChoices((all) => ({ ...all, [deviceId]: list }));
        return list;
      }),
    [],
  );

  // A paired computer that shows up on the network says what it syncs.
  const found = new Set(nearby.map((computer) => computer.deviceId));
  const onlineKey = (peers ?? [])
    .filter((peer) => found.has(peer.deviceId))
    .map((peer) => peer.deviceId)
    .join();
  const asked = useRef(new Set<string>());
  useEffect(() => {
    for (const deviceId of onlineKey ? onlineKey.split(",") : []) {
      if (asked.current.has(deviceId)) continue;
      asked.current.add(deviceId);
      loadChoices(deviceId).catch(() => asked.current.delete(deviceId));
    }
  }, [onlineKey, loadChoices]);

  const fail = (deviceId: string, e: unknown) => setStatus({ deviceId, kind: "error", text: failureText(e) });

  /** Syncs, asking first about workspaces never asked about. */
  const sync = async (deviceId: string) => {
    setError(null);
    setStatus(null);
    setChooser(null);
    setBusyId(deviceId);
    try {
      const list = await loadChoices(deviceId);
      const fresh = list.filter((choice) => choice.included === null);
      if (fresh.length > 0) {
        setChooser({
          deviceId,
          onlyNew: true,
          choices: fresh,
          picks: fresh.map(() => true),
        });
        return;
      }
      if (!list.some((choice) => choice.included)) {
        setStatus({ deviceId, kind: "error", text: t("syncNothingChosen") });
        return;
      }
      setStatus({
        deviceId,
        kind: "done",
        text: summaryText(await syncWith(deviceId)),
      });
      void loadChoices(deviceId).catch(() => {});
    } catch (e) {
      fail(deviceId, e);
    } finally {
      setBusyId(null);
      reload();
    }
  };

  const chooseWorkspaces = (deviceId: string) => {
    setStatus(null);
    setBusyId(deviceId);
    loadChoices(deviceId)
      .then((list) =>
        setChooser({
          deviceId,
          onlyNew: false,
          choices: list,
          picks: list.map((choice) => choice.included ?? true),
        }),
      )
      .catch((e: unknown) => {
        fail(deviceId, e);
        reload();
      })
      .finally(() => setBusyId(null));
  };

  const confirmChoice = (current: Chooser) => {
    const picked = current.choices.map((choice, index) => ({
      uids: choice.uids,
      included: current.picks[index],
    }));
    setSyncScope(current.deviceId, picked)
      .then(() => {
        setChooser(null);
        if (current.onlyNew) void sync(current.deviceId);
        else void loadChoices(current.deviceId).catch(() => {});
      })
      .catch((e: unknown) => fail(current.deviceId, e));
  };

  const pair = (deviceId: string, code: string) => {
    setError(null);
    setStatus(null);
    setBusyId(deviceId);
    pairWith(deviceId, code)
      .then(() => {
        setPairingId(null);
        reload();
        void sync(deviceId);
      })
      .catch((e: unknown) => {
        fail(deviceId, e);
        setBusyId(null);
      });
  };

  const paired = new Set((peers ?? []).map((peer) => peer.deviceId));
  const unpaired = nearby.filter((computer) => !paired.has(computer.deviceId));
  const hasPeers = peers !== null && peers.length > 0;

  return (
    <>
      {hasPeers && (
        <section className="settings-group">
          <h3>{t("syncPairedComputersTitle")}</h3>
          <p className="settings-description">{t("syncDescription")}</p>
          <div className="sync-devices">
            {peers.map((peer) => (
              <ComputerCard
                key={peer.deviceId}
                peer={peer}
                online={found.has(peer.deviceId)}
                busy={busyId === peer.deviceId}
                disabled={busyId !== null}
                choices={choices[peer.deviceId]}
                status={status?.deviceId === peer.deviceId ? status : null}
                chooser={chooser?.deviceId === peer.deviceId ? chooser : null}
                onSync={() => void sync(peer.deviceId)}
                onChoose={() => chooseWorkspaces(peer.deviceId)}
                onForget={() => void forget(peer)}
                onPick={(index, included) =>
                  setChooser(
                    (current) =>
                      current && {
                        ...current,
                        picks: current.picks.map((pick, i) => (i === index ? included : pick)),
                      },
                  )
                }
                onConfirm={() => chooser && confirmChoice(chooser)}
                onCancel={() => setChooser(null)}
              />
            ))}
          </div>
        </section>
      )}

      <section className="settings-group">
        <h3>{t("syncPairComputerTitle")}</h3>
        <p className="settings-description">
          {hasPeers ? t("syncPairPhoneHint") : `${t("syncDescription")} ${t("syncPairPhoneHint")}`}
        </p>
        <div className="setting-rows">
          {unpaired.length === 0 && (
            <div className="setting-row">
              <span className="sync-radar" aria-hidden>
                <span />
                <span />
                <MonitorIcon />
              </span>
              <div className="setting-row-text">
                <div className="setting-row-title">{t("syncSearching")}</div>
                <div className="settings-description">{t("syncSearchingHint")}</div>
              </div>
            </div>
          )}
          {unpaired.map((computer) => {
            const open = pairingId === computer.deviceId;
            return (
              <div key={computer.deviceId} className="sync-computer">
                <SettingRow
                  icon={<MonitorIcon />}
                  title={computer.name}
                  description={t("syncNotPairedYet")}
                  action={
                    <button
                      type="button"
                      className={`button${open ? "" : " primary"}`}
                      disabled={busyId !== null}
                      onClick={() => {
                        setPairingId(open ? null : computer.deviceId);
                        setStatus(null);
                      }}
                    >
                      {open ? t("cancel") : t("syncPair")}
                    </button>
                  }
                />
                {open && (
                  <CodeField busy={busyId === computer.deviceId} onSubmit={(code) => pair(computer.deviceId, code)} />
                )}
                {status?.deviceId === computer.deviceId && (
                  <div className="sync-computer-status">
                    <Status kind={status.kind} text={status.text} />
                  </div>
                )}
              </div>
            );
          })}
        </div>
        {error && <Status kind="error" text={error} />}
      </section>
    </>
  );
}
