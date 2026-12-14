// 界面预览用的示例数据（ui-preview.html?demo）：稿件、编号全是编的，各平台都处在正常状态。
// 和 ui-preview.html 里那套测试数据的区别：那套是为了把各种出错的样子都摆出来，这套是为了好看。
const HOUR = 3600000;
const TRACK = '11111111-1111-4111-8111-111111111111';

export function demoData(now, { lang, theme }) {
  const ok = (ago) => ({ enabled: true, status: 'ok', okAt: now - ago * HOUR, checkedAt: now - ago * HOUR, nextAt: now + (1 - ago) * HOUR });
  const ms = (id, provider, journal, ref, title, statusText, stage, active, hoursAgo, extra = {}) => [id, { id, provider, journal, ref, title, statusText, stage, active, changedAt: now - hoursAgo * HOUR, url: 'https://example.org/', ...extra }];
  return {
    settings: { intervalMin: 60, notify: true, lang, theme, aipSites: ['apl.peerx-press.org'], scicloudSites: [], elsevierTracks: [TRACK] },
    prov: {
      wiley: ok(0.4),
      mdpi: ok(0.3),
      optica: ok(0.2),
      elsevier: { ...ok(0.5), data: { refs: { [TRACK]: 'elsevier:APSUSC-D-26-01234' } } },
      'aip:apl.peerx-press.org': ok(0.25),
    },
    ms: Object.fromEntries([
      ms('wiley:1', 'wiley', 'Small', 'smll.202609876', 'Self-healing hydrogel coatings for flexible strain sensors', 'Revision Requested', 'revision', true, 0.5, { unread: true, submittedAt: now - 900 * HOUR }),
      ms('wiley:2', 'wiley', 'Advanced Materials', 'adma.202612345', 'Solvent-free synthesis of porous carbon anodes for sodium-ion batteries', 'Under Review', 'review', true, 30, { submittedAt: now - 400 * HOUR }),
      ms('mdpi:1', 'mdpi', 'Sensors', 'sensors-3912045', 'Low-cost humidity sensing with printed graphene oxide films', 'Pending editor decision', 'decision', true, 80, { submittedAt: now - 700 * HOUR }),
      ms('elsevier:APSUSC-D-26-01234', 'elsevier', 'Applied Surface Science', 'APSUSC-D-26-01234', 'Interface engineering of perovskite films for stable photodetectors', 'Under Review（审稿人已接受 2，已审回 1）', 'review', true, 90, { submittedAt: now - 1100 * HOUR }),
      ms('aip:apl.peerx-press.org:1', 'aip:apl.peerx-press.org', 'Applied Physics Letters', 'APL26-AR-01234', 'Thermal transport in twisted bilayer boron nitride', 'Associate Editor Assignment Started', 'editor', true, 5, { submittedAt: now - 60 * HOUR }),
      ms('optica:2', 'optica', 'Optics Letters', '512345', 'Broadband anti-reflection coatings from nanoimprinted polymer films', 'Published', 'published', false, 300, { submittedAt: now - 3000 * HOUR }),
      ms('optica:1', 'optica', 'Optics Express', '498765', 'Fast phase retrieval for lensless imaging', 'Rejected', 'rejected', false, 2500, { submittedAt: now - 5000 * HOUR }),
      ms('mdpi:2', 'mdpi', 'Materials', 'materials-3701122', 'Recycled glass fibres as reinforcement in printed composites', 'Website online', 'published', false, 900, { submittedAt: now - 2600 * HOUR }),
    ]),
    log: [
      { t: now - 0.5 * HOUR, source: 'Elsevier', level: 'info', message: '1 篇' },
      { t: now - 0.4 * HOUR, source: 'Wiley', level: 'info', message: '2 篇' },
      { t: now - 0.3 * HOUR, source: 'MDPI', level: 'info', message: '2 篇' },
    ],
  };
}
