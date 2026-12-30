import {
  ATTRIBUTE_KEYS,
  ATTRIBUTE_META,
  ROLE_3V3_META,
  formatHeight,
  formatHeightShort,
  formatWeight,
  type AttributePillarKey,
  type PlayerAttributeProfile,
} from "@/lib/attributes";

const PILLAR_ORDER: {
  key: AttributePillarKey;
  scoreKey: keyof PlayerAttributeProfile["pillarBreakdown"];
}[] = [
  { key: "Scoring", scoreKey: "scoring" },
  { key: "Playmaking", scoreKey: "playmaking" },
  { key: "Defense & Glass", scoreKey: "defenseGlass" },
  { key: "Athleticism", scoreKey: "athleticism" },
];

function barTone(v: number): string {
  if (v >= 7.5) return "bg-win";
  if (v >= 6.0) return "bg-court-ink";
  if (v <= 4.0) return "bg-loss/70";
  return "bg-ink/60";
}

function numTone(v: number): string {
  if (v >= 7.5) return "text-win font-extrabold";
  if (v >= 6.0) return "text-court-ink font-bold";
  if (v <= 4.0) return "text-loss/80 font-semibold";
  return "text-ink font-bold";
}

export function ScoutingProfileCard({
  profile,
}: {
  profile: PlayerAttributeProfile;
}) {
  const roleMeta = ROLE_3V3_META[profile.role3v3];
  const hasRole = profile.rated || profile.role3v3Override !== null;
  const hasExplicitWingspan =
    profile.wingspanCm !== null &&
    profile.wingspanCm !== undefined &&
    profile.wingspanCm !== profile.heightCm;

  return (
    <section className="glass-1 space-y-4 rounded-2xl p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="label text-muted">Pro Scouting Profile · 12 Attributes</div>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <span
              title={hasRole ? roleMeta.hint : "No games yet"}
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-extrabold ring-1 ${
                hasRole ? roleMeta.badgeClass : "bg-black/[0.05] text-muted ring-black/10"
              }`}
            >
              3v3: {hasRole ? roleMeta.label : "Unrated"}
            </span>
            <span className="tabular text-xs font-semibold text-muted">
              Scout{" "}
              <span className="font-extrabold text-ink">
                {profile.scoutingScore.toFixed(2)}
              </span>
            </span>
            {profile.rated && (
            <span
              title={`Multi-role floor & switchability · Role fit: HDL ${profile.roleScores.handler.toFixed(1)}, WNG ${profile.roleScores.wing.toFixed(1)}, BIG ${profile.roleScores.big.toFixed(1)}`}
              className="tabular text-xs font-semibold text-muted"
            >
              Versatility{" "}
              <span className={`font-extrabold ${numTone(profile.versatility)}`}>
                {profile.versatility.toFixed(1)}
              </span>
            </span>
            )}
          </div>
          {profile.rated && (
          <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] font-semibold text-muted">
            <span>Handler {profile.roleScores.handler.toFixed(1)}</span>
            <span>Wing {profile.roleScores.wing.toFixed(1)}</span>
            <span>Big {profile.roleScores.big.toFixed(1)}</span>
          </div>
          )}
        </div>

        {(profile.heightCm || profile.weightKg) && (
          <div className="text-right text-xs text-muted">
            <div className="tabular font-semibold text-ink">
              {profile.heightCm ? formatHeight(profile.heightCm) : "Height unset"}
              {profile.weightKg ? ` · ${formatWeight(profile.weightKg)}` : ""}
            </div>
            <div>
              Wingspan:{" "}
              {hasExplicitWingspan
                ? formatHeightShort(profile.effectiveWingspanCm)
                : profile.heightCm
                  ? `${formatHeightShort(profile.heightCm)} (= height)`
                  : "Unset"}
            </div>
          </div>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        {PILLAR_ORDER.map(({ key, scoreKey }) => {
          const attrs = ATTRIBUTE_KEYS.filter(
            (k) => ATTRIBUTE_META[k].category === key,
          );
          const pillarAvg = profile.pillarBreakdown[scoreKey];
          return (
            <div
              key={key}
              className="space-y-2 rounded-xl bg-black/[0.03] p-3 ring-1 ring-black/5"
            >
              <div className="flex items-center justify-between border-b border-black/5 pb-1.5">
                <span className="text-xs font-extrabold uppercase tracking-wider text-ink">
                  {key}
                </span>
                <span className={`tabular text-xs ${numTone(pillarAvg)}`}>
                  {pillarAvg.toFixed(1)}
                </span>
              </div>

              <div className="space-y-1.5">
                {attrs.map((k) => {
                  const val = profile.effective[k];
                  const isOverride = profile.overrides[k] !== undefined;
                  return (
                    <div key={k} className="space-y-0.5" title={ATTRIBUTE_META[k].hint}>
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-ink">
                          {ATTRIBUTE_META[k].label}
                          {isOverride && (
                            <span className="ml-1 text-[10px] font-bold text-court-ink">
                              ★
                            </span>
                          )}
                        </span>
                        <span className={`tabular ${numTone(val)}`}>
                          {val.toFixed(1)}
                        </span>
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-black/[0.08]">
                        <div
                          className={`h-full rounded-full ${barTone(val)}`}
                          style={{ width: `${Math.min(100, Math.max(8, val * 10))}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
