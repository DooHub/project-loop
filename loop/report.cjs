const number = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 2 });
const fmt = n => number.format(n);
const minutes = n => n == null ? '미입력' : fmt(n) + '분';
const escape = text => String(text).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');

function trend(points, limit) {
  const left = 65, right = 690, top = 23, bottom = 185;
  const x = i => left + (right-left)*i/Math.max(1,points.length-1);
  const y = value => bottom - (bottom-top)*value/limit;
  const ticks = [0, 0.5, 1].map(f => `<line x1="${left}" x2="${right}" y1="${y(f*limit)}" y2="${y(f*limit)}" stroke="#d3dedb"/>
    <text x="${left-8}" y="${y(f*limit)+4}" text-anchor="end">${fmt(f*limit)}분</text>`).join('');
  const labels = points.map((p,i) => i % Math.ceil(points.length/5) === 0 || i === points.length-1
    ? `<text x="${x(i)}" y="211" text-anchor="middle">${p.label}</text>` : '').join('');
  function series(key, color, dashed) {
    let newSegment = true;
    const path = [], dots = [];
    points.forEach((p,i) => {
      if (p[key] == null) { newSegment = true; return; }
      path.push((newSegment ? 'M' : 'L') + x(i) + ' ' + y(p[key]));
      // Keep isolated observations visible even in long histories.
      if (points.length <= 50 || newSegment || points[i+1]?.[key] == null) {
        dots.push(`<circle cx="${x(i)}" cy="${y(p[key])}" r="${dashed?3:4}" fill="${color}"><title>${p.label} · ${minutes(p[key])}</title></circle>`);
      }
      newSegment = false;
    });
    return `<path d="${path.join(' ')}" fill="none" stroke="${color}" stroke-width="3" ${dashed?'stroke-dasharray="6 4"':''}/>${dots.join('')}`;
  }
  return `<svg viewBox="0 0 730 225" role="img" aria-label="준비 단계부터 작업 번호순으로 누적한 기록 시간. 세로축 단위는 분.">${ticks}${labels}${series('agent','#225fa1',false)}${series('human','#aa4c20',true)}</svg>`;
}

module.exports = function renderReport(rows, prep) {
  const points = [{label:'준비', human:prep, agent:0}];
  let reviews = 0, reviewed = 0, elapsed = 0, ended = 0;
  for (const row of [...rows].reverse()) {
    if (row.review != null) { reviews += row.review; reviewed++; }
    if (row.ended != null) { elapsed += row.ended-row.started; ended++; }
    points.push({label:'#'+row.id, human:row.review == null ? null : (prep??0)+reviews,
      agent:row.ended == null ? null : elapsed/60000});
  }
  const human = prep != null || reviewed ? (prep??0)+reviews : null;
  const agent = ended ? elapsed/60000 : null;
  const max = Math.max(1,human??0,agent??0);
  const unit = 10 ** Math.floor(Math.log10(max));
  const limit = [1,2,5,10].find(v=>v*unit >= max)*unit;
  function bar(label, value, note, css) {
    return `<div class="metric ${css}"><div class="line"><b>${label}</b><strong>${value == null ? '기록 없음' : minutes(value)}</strong></div>
      <div class="track"><i style="width:${(value??0)*100/limit}%"></i></div><small>${note}</small></div>`;
  }
  const token = (r,k) => r.samples ? fmt(r[k])+(r.missing?' (부분)':'') : '미제공';
  const samples = rows.filter(r=>r.samples);
  const tokens = key => samples.length ? fmt(samples.reduce((s,r)=>s+r[key],0)) : '미제공';
  const table = rows.map(r => {
    const cells = [r.id, r.agent ?? 'codex', new Date(r.started).toLocaleString('ko-KR'), r.status,
      r.ended == null ? '진행 시간 미확정' : fmt((r.ended-r.started)/1000),
      r.review == null ? '미입력' : fmt(r.review),token(r,'input'),token(r,'output')];
    return '<tr>'+cells.map(v=>'<td>'+escape(v)+'</td>').join('')+'</tr>';
  }).join('');
  return `<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>프로젝트 작업 보고서</title><style>
*{box-sizing:border-box}body{margin:0;background:#f1f4f1;color:#192f2d;font:16px/1.6 "Malgun Gothic",system-ui,sans-serif}main{max-width:1020px;margin:auto;padding:44px 20px}
h1,h2,p{margin:0}h1{font-size:clamp(26px,5vw,40px);letter-spacing:-.05em}h2{font-size:21px;margin-bottom:14px}section{background:white;border:1px solid #cfdbd6;border-radius:12px;padding:clamp(16px,3vw,32px);margin-top:18px}
p,small{color:#48615c}small{font-size:14px}.line,.legend{display:flex;align-items:baseline;justify-content:space-between;gap:12px}.line strong{font-size:25px;font-variant-numeric:tabular-nums}.track{height:13px;background:#eef1ef;border-radius:4px;margin:5px 0;overflow:hidden}.track i{display:block;height:100%;background:currentColor}.metric{margin:15px 0}.human{color:#aa4c20}.agent{color:#225fa1}.legend{justify-content:flex-start;flex-wrap:wrap;font-weight:600;font-size:14px}.caption{font-size:14px;margin-top:12px}.axis{display:flex;justify-content:space-between;border-top:1px solid #9aaea7;color:#48615c;font-size:13px}
svg{display:block;width:100%;min-width:410px}svg text{font:14px system-ui;fill:#47615b}.scroll{overflow-x:auto}table{border-collapse:collapse;width:100%;white-space:nowrap;font-variant-numeric:tabular-nums}th,td{padding:9px;border-bottom:1px solid #dce5df;text-align:right}th{background:#f3f6f4}th:nth-child(2),td:nth-child(2),th:nth-child(3),td:nth-child(3){text-align:left}summary{cursor:pointer;font-weight:bold}a{color:#225fa1}
</style><main><header><h1>프로젝트 작업 보고서</h1><p>작업 ${rows.length}건 · 사람의 준비·검토 시간과 에이전트 실행 경과 비교</p></header>
<section><h2>기록된 총시간</h2>
${bar('Human Power',human,'준비 소요 '+minutes(prep)+' · 검토 '+(reviewed?minutes(reviews):'미입력')+' ('+reviewed+'/'+rows.length+'건 입력)','human')}
${bar('Agent Power',agent,'종료 시각이 기록된 작업 '+ended+'/'+rows.length+'건의 경과 합계','agent')}
<div class="axis"><span>0분</span><span>${fmt(limit/2)}분</span><span>${fmt(limit)}분</span></div>
<p class="caption">두 막대는 같은 눈금을 사용합니다. 미입력 시간은 합계에서 제외합니다.</p></section>
<section><h2>작업별 누적 시간</h2><div class="legend"><span class="human">┄ Human Power</span><span class="agent">━ Agent Power</span></div>
${rows.length ? '<div class="scroll">'+trend(points,limit)+'</div><p class="caption">작업 번호순으로 준비 시간은 한 번, 검토 시간과 실행 시간은 작업마다 더합니다. 해당 작업의 값이 없으면 점을 생략합니다.</p>' : '<p>첫 요청을 기록하면 누적 시간이 표시됩니다. <a href="Manual.html">훅 설정 확인</a></p>'}</section>
<section><h2>토큰 사용량</h2><p>입력 <b>${tokens('input')}</b> · 출력 <b>${tokens('output')}</b> 토큰</p><small>사용량 수신 ${samples.length}/${rows.length}건 · 부분 수집 ${samples.filter(r=>r.missing).length}건</small></section>
<section><details><summary>작업별 원본 기록 (${rows.length}건)</summary><div class="scroll"><table><thead><tr>${['번호','에이전트','시작 시각','상태','경과(초)','검토(분)','입력 토큰','출력 토큰'].map(h=>'<th>'+h+'</th>').join('')}</tr></thead><tbody>${table}</tbody></table></div></details><small>자료 · loop-data.sqlite</small></section></main></html>`;
};
