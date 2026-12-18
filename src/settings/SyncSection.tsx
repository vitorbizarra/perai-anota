import { listen } from "@tauri-apps/api/event";
import { useCallback, useEffect, useState } from "react";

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
import { format, t } from "../i18n";
import { translateError } from "../i18n/errors";
import { IS_MOBILE } from "../platform";
import { GearIcon, MonitorIcon, PhoneIcon, SyncIcon, TrashIcon } from "../sidebar/icons";
import { WorkspaceAvatar, workspaceLabel } from "../sidebar/WorkspaceAvatar";
import { SettingRow } from "../ui/SettingRow";
import { Switch } from "../ui/Switch";

/** How often the computer checks on a pairing, and the phone on the network. */
const POLL_MS = 1500;

function lastSyncText(peer: Peer): string {
  return peer.lastSync === null
    ? t("syncNever")
    : format("syncLast", { when: relative(new Date(peer.lastSync)) });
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

function summaryText(summary: SyncSummary): string {
  const count = (applied: SyncSummary["received"]) => applied.pages + applied.events + applied.other;
  const received = count(summary.received);
  const sent = count(summary.sent);
  if (received === 0 && sent === 0 && summary.files === 0) return t("syncUpToDate");
  return format("syncDone", { received: String(received), sent: String(sent) });
}

/** Paired devices, each with the time of its last sync and a way to forget it. */
function usePeers() {
  const [peers, setPeers] = useState<Peer[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(() => {
    syncInfo()
      .then((info) => setPeers(info.peers))
      .catch((e: unknown) => setError(translateError(e)));
  }, []);
  useEffect(reload, [reload]);
  const forget = (deviceId: string) => {
    forgetDevice(deviceId)
      .then(reload)
      .catch((e: unknown) => setError(translateError(e)));
  };
  return { peers, error, setError, reload, forget };
}

function ForgetButton({ onForget }: { onForget: () => void }) {
  return (
    <button type="button" className="icon-button" onClick={onForget} aria-label={t("syncForget")} title={t("syncForget")}>
      <TrashIcon />
    </button>
  );
}

export function SyncSection() {
  return IS_MOBILE ? <PhoneSync /> : <ComputerSync />;
}

/** The computer: its paired phones, and a code to pair one more. */
function ComputerSync() {
  const { peers, error, setError, reload, forget } = usePeers();
  const [pairing, setPairing] = useState<PairingState>({ state: "idle" });

  useEffect(() => {
    const unlisten = [listen("sync-synced", reload), listen("sync-paired", reload)];
    return () => unlisten.forEach((stop) => void stop.then((f) => f()));
  }, [reload]);

  // While a code shows, watch for the phone; leaving the section stops pairing.
  const waiting = pairing.state === "waiting";
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => {
      pairingState().then(setPairing).catch(() => {});
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [waiting]);
  useEffect(() => () => void stopPairing().catch(() => {}), []);

  const showCode = () => {
    setError(null);
    startPairing()
      .then((code) => setPairing({ state: "waiting", code }))
      .catch((e: unknown) => setError(translateError(e)));
  };
  const cancel = () => {
    void stopPairing().catch(() => {});
    setPairing({ state: "idle" });
  };

  return (
    <>
      <section className="settings-group">
        <h3>{t("syncPhonesTitle")}</h3>
        <p className="settings-description">{t("syncDescription")}</p>
        <div className="setting-rows">
          {peers?.length === 0 && (
            <SettingRow icon={<PhoneIcon />} title={t("syncNoPhones")} description={t("syncNoPhonesHint")} action={null} />
          )}
          {peers?.map((peer) => (
            <SettingRow
              key={peer.deviceId}
              icon={<PhoneIcon />}
              title={peer.name}
              description={lastSyncText(peer)}
              action={<ForgetButton onForget={() => forget(peer.deviceId)} />}
            />
          ))}
        </div>
      </section>

      <section className="settings-group">
        <h3>{t("syncPairTitle")}</h3>
        <p className="settings-description">{t("syncPairComputerHint")}</p>
        {pairing.state === "waiting" ? (
          <div className="sync-code-card">
            <span className="sync-code" aria-label={pairing.code.split("").join(" ")}>
              {pairing.code.slice(0, 3)} {pairing.code.slice(3)}
            </span>
            <span className="settings-description">{t("syncWaitingForPhone")}</span>
            <button type="button" className="button" onClick={cancel}>
              {t("cancel")}
            </button>
          </div>
        ) : (
          <div className="sync-pair-actions">
            <button type="button" className="button primary" onClick={showCode}>
              <SyncIcon />
              {t("syncShowCode")}
            </button>
            {pairing.state === "paired" && (
              <span className="settings-description">{format("syncPairedWith", { name: pairing.name })}</span>
            )}
            {pairing.state === "locked" && <span className="settings-error">{t("syncLocked")}</span>}
          </div>
        )}
        <p className="settings-description">{t("syncFirewallHint")}</p>
        {error && <p className="settings-error">{error}</p>}
      </section>
    </>
  );
}

const PLACE_LABEL = { both: "syncPlaceBoth", computer: "syncPlaceComputer", phone: "syncPlacePhone" } as const;

/** Which workspaces sync with a computer: every one, or only the new ones. */
interface Chooser {
  deviceId: string;
  /** Only workspaces never asked about, before a sync goes on. */
  onlyNew: boolean;
  choices: SyncChoice[];
  picks: boolean[];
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
            <WorkspaceAvatar workspace={{ id: 0, name: choice.name, icon: choice.icon, color: choice.color }} />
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

/** The phone: the computers on the network, to pair with and sync. */
function PhoneSync() {
  const { peers, error, setError, reload, forget } = usePeers();
  const [nearby, setNearby] = useState<Nearby[]>([]);
  const [pairingId, setPairingId] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [chooser, setChooser] = useState<Chooser | null>(null);

  useEffect(() => {
    const look = () => nearbyComputers().then(setNearby).catch((e: unknown) => setError(translateError(e)));
    look();
    const timer = setInterval(look, POLL_MS);
    return () => clearInterval(timer);
  }, [setError]);

  /** Syncs, asking first about workspaces never asked about. */
  const sync = async (deviceId: string) => {
    setError(null);
    setResult(null);
    setChooser(null);
    setBusyId(deviceId);
    try {
      const choices = await syncWorkspaces(deviceId);
      const fresh = choices.filter((choice) => choice.included === null);
      if (fresh.length > 0) {
        setChooser({ deviceId, onlyNew: true, choices: fresh, picks: fresh.map(() => true) });
        return;
      }
      if (!choices.some((choice) => choice.included)) {
        setError(t("syncNothingChosen"));
        return;
      }
      setResult(summaryText(await syncWith(deviceId)));
    } catch (e) {
      setError(failureText(e));
    } finally {
      setBusyId(null);
      reload();
    }
  };

  const chooseWorkspaces = (deviceId: string) => {
    setError(null);
    setResult(null);
    setBusyId(deviceId);
    syncWorkspaces(deviceId)
      .then((choices) =>
        setChooser({ deviceId, onlyNew: false, choices, picks: choices.map((choice) => choice.included ?? true) }),
      )
      .catch((e: unknown) => setError(failureText(e)))
      .finally(() => setBusyId(null));
  };

  const confirmChoice = (current: Chooser) => {
    const choices = current.choices.map((choice, index) => ({ uids: choice.uids, included: current.picks[index] }));
    setSyncScope(current.deviceId, choices)
      .then(() => {
        setChooser(null);
        if (current.onlyNew) void sync(current.deviceId);
      })
      .catch((e: unknown) => setError(translateError(e)));
  };

  const pair = (deviceId: string) => {
    setError(null);
    setResult(null);
    setBusyId(deviceId);
    pairWith(deviceId, code)
      .then(() => {
        setPairingId(null);
        setCode("");
        reload();
        void sync(deviceId);
      })
      .catch((e: unknown) => {
        setError(failureText(e));
        setBusyId(null);
      });
  };

  const paired = new Map((peers ?? []).map((peer) => [peer.deviceId, peer]));
  const found = new Set(nearby.map((computer) => computer.deviceId));
  // Paired computers not on the network now still show, to forget them.
  const away = (peers ?? []).filter((peer) => !found.has(peer.deviceId));

  return (
    <>
      <section className="settings-group">
        <h3>{t("syncComputersTitle")}</h3>
        <p className="settings-description">{t("syncDescription")}</p>
        <div className="setting-rows">
          {nearby.length === 0 && (
            <SettingRow
              icon={<span className="sync-searching" aria-hidden />}
              title={t("syncSearching")}
              description={t("syncSearchingHint")}
              action={null}
            />
          )}
          {nearby.map((computer) => {
            const peer = paired.get(computer.deviceId);
            const busy = busyId === computer.deviceId;
            return (
              <div key={computer.deviceId} className="sync-computer">
                <SettingRow
                  icon={<MonitorIcon />}
                  title={peer?.name ?? computer.name}
                  description={peer ? lastSyncText(peer) : t("syncNotPairedYet")}
                  action={
                    peer ? (
                      <>
                        <button
                          type="button"
                          className="button primary"
                          disabled={busyId !== null}
                          onClick={() => void sync(computer.deviceId)}
                        >
                          <SyncIcon />
                          {busy ? t("syncSyncing") : t("syncNow")}
                        </button>
                        <button
                          type="button"
                          className="icon-button"
                          disabled={busyId !== null}
                          onClick={() => chooseWorkspaces(computer.deviceId)}
                          aria-label={t("syncChooseWorkspaces")}
                          title={t("syncChooseWorkspaces")}
                        >
                          <GearIcon />
                        </button>
                        <ForgetButton onForget={() => forget(computer.deviceId)} />
                      </>
                    ) : (
                      <button
                        type="button"
                        className="button"
                        disabled={busyId !== null}
                        onClick={() => {
                          setPairingId(pairingId === computer.deviceId ? null : computer.deviceId);
                          setCode("");
                          setError(null);
                        }}
                      >
                        {t("syncPair")}
                      </button>
                    )
                  }
                />
                {peer && chooser?.deviceId === computer.deviceId && (
                  <ScopeChooser
                    chooser={chooser}
                    computer={peer.name}
                    busy={busyId !== null}
                    onPick={(index, included) =>
                      setChooser({ ...chooser, picks: chooser.picks.map((pick, i) => (i === index ? included : pick)) })
                    }
                    onConfirm={() => confirmChoice(chooser)}
                    onCancel={() => setChooser(null)}
                  />
                )}
                {!peer && pairingId === computer.deviceId && (
                  <form
                    className="sync-code-form"
                    onSubmit={(event) => {
                      event.preventDefault();
                      if (code.length === 6) pair(computer.deviceId);
                    }}
                  >
                    <label className="settings-description" htmlFor="sync-code">
                      {t("syncEnterCode")}
                    </label>
                    <input
                      id="sync-code"
                      className="sync-code-input"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={6}
                      autoFocus
                      value={code}
                      onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
                    />
                    <button type="submit" className="button primary" disabled={code.length !== 6 || busy}>
                      {busy ? t("syncPairing") : t("syncPair")}
                    </button>
                  </form>
                )}
              </div>
            );
          })}
          {away.map((peer) => (
            <SettingRow
              key={peer.deviceId}
              icon={<MonitorIcon />}
              title={peer.name}
              description={`${t("syncAway")} · ${lastSyncText(peer)}`}
              action={<ForgetButton onForget={() => forget(peer.deviceId)} />}
            />
          ))}
        </div>
        {result && <p className="settings-description sync-result">{result}</p>}
        {error && <p className="settings-error">{error}</p>}
      </section>
    </>
  );
}
