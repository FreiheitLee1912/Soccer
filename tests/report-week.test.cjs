const assert = require('node:assert/strict');
const {test} = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');
const html = fs.readFileSync('japanese-players.html', 'utf8');
const script = html.match(/<script>\s*([\s\S]*?)<\/script>/)[1];
const seed = JSON.parse(html.match(/<script[^>]*id="seed"[^>]*>([\s\S]*?)<\/script>/)[1]);
const elements = {};
const document = {getElementById(id){return elements[id] ||= {value:'',innerHTML:'',textContent:id==='seed'?JSON.stringify(seed):'',addEventListener(){},setAttribute(){},classList:{toggle(){}}}},querySelectorAll(){return []}};
const ctx = vm.createContext({document,location:{protocol:'file:'},window:{},console,URL,Blob});
vm.runInContext(script,ctx);
test('missing weekly ratings distinguish unused, absent, unrated and unknown records',()=>{
  for(const [rows,label] of [
    [[{status:'Unused substitute',rating:null}],'Unused substitute'],
    [[{status:'Not in match squad',rating:null}],'Not in match squad'],
    [[{status:'Substitute',rating:null}],'No rating'],
    [[],'Not yet confirmed']
  ]) assert.ok(vm.runInContext(`weeklyRatingCell(${JSON.stringify(rows)})`,ctx).includes(label));
  assert.ok(vm.runInContext("weeklyRatingCell([{status:'Started',rating:7.1}])",ctx).includes('7.1'));
  const mixed=vm.runInContext("weeklyRatingCell([{status:'Started',rating:7.1},{status:'Substitute',rating:null}])",ctx);
  assert.ok(mixed.includes('7.1')&&mixed.includes('No rating'));
});
test('Monday belongs to the preceding Sunday; Friday and Sunday share the week',()=>{
  for (const d of ['2026-10-09','2026-10-11','2026-10-12']) assert.equal(vm.runInContext(`reportWeek('${d}T20:00:00+02:00')`,ctx),'2026-W41');
});
test('Tuesday through Thursday belong to the upcoming Sunday',()=>{
  for (const d of ['2026-10-13','2026-10-14','2026-10-15']) assert.equal(vm.runInContext(`reportWeek('${d}T20:00:00+02:00')`,ctx),'2026-W42');
});
test('local kickoff date wins over JST and UTC dates',()=>{
  assert.equal(vm.runInContext("reportWeek('2026-10-12T23:30:00+01:00')",ctx),'2026-W41');
});
test('weekend spans Friday to Monday across year boundary',()=>{
  assert.equal(vm.runInContext("weekendRange('2026-W42').map(d=>d.toISOString().slice(0,10)).join(',')",ctx),'2026-10-16,2026-10-19');
  assert.equal(vm.runInContext("reportWeek('2027-01-04T20:00:00+01:00')",ctx),'2026-W53');
});
test('loaded records are regrouped, not trusted by their old CSV week',()=>{
  assert.equal(vm.runInContext("records.find(r=>r.match_id==='5795468').week",ctx),'2026-W41');
});
test('scheduled fixtures are sorted by kickoff across leagues and respect player search',()=>{
  vm.runInContext(`fixtureData={updated_at:'2026-10-13',fixtures:[
    {match_id:'later',club_id:9826,kickoff_local:'2026-10-18T14:00:00',kickoff_utc:'2026-10-18T13:00:00Z'},
    {match_id:'earlier',club_id:9826,kickoff_local:'2026-10-15T18:45:00',kickoff_utc:'2026-10-15T16:45:00Z'}]}`,ctx);
  elements.week.value='2026-W42';elements.search.value='Kamada';
  assert.equal(vm.runInContext("scheduledRows().map(x=>x.f.match_id).join(',')",ctx),'earlier,later');
  elements.search.value='';
});
test('weekly CSV contains Monday in W41 and excludes it from W42',async()=>{
  vm.runInContext("updateWeeklyDownload('2026-W41')",ctx);
  const csv=await (await fetch(elements.csvlink.href)).text();
  assert.ok(csv.includes('5795468'));
  assert.ok(csv.includes('"2026-W41"'));
  vm.runInContext("updateWeeklyDownload('2026-W42')",ctx);
  assert.ok(!(await (await fetch(elements.csvlink.href)).text()).includes('5795468'));
});
test('unknown local kickoff does not invent a reporting week',()=>{
  assert.equal(vm.runInContext("reportWeek('')",ctx),null);
  assert.equal(vm.runInContext("reportWeek('2026-02-30T20:00:00')",ctx),null);
});
test('Endo is excluded from Champions League fixtures but retains domestic fixtures',()=>{
  vm.runInContext(`fixtureData={updated_at:'2026-10-13',fixtures:[
    {match_id:'endo-domestic',club_id:8650,competition:'Premier League',kickoff_local:'2026-10-17T15:00:00',kickoff_utc:'2026-10-17T14:00:00Z'},
    {match_id:'endo-europe',club_id:8650,competition:'Champions League',kickoff_local:'2026-10-14T20:00:00',kickoff_utc:'2026-10-14T19:00:00Z'},
    {match_id:'endo-cup',club_id:8650,competition:'EFL Cup',kickoff_local:'2026-10-28T20:00:00',kickoff_utc:'2026-10-28T20:00:00Z'}]}`,ctx);
  elements.search.value='Endo';elements.week.value='2026-W42';
  const competitions=JSON.parse(vm.runInContext('JSON.stringify(scheduledRows().map(x=>x.f.competition))',ctx));
  assert.ok(competitions.includes('Premier League'));
  assert.ok(!competitions.includes('Champions League'));
  elements.week.value='2026-W44';
  assert.ok(vm.runInContext("scheduledRows().some(x=>x.f.competition==='EFL Cup')",ctx));
  elements.search.value='';
});
test('summary shows separate season Sofascore rating without weekly match records',()=>{
  const savedRecords=vm.runInContext('records',ctx);
  vm.runInContext('records=[]',ctx);
  vm.runInContext(`sofascoreData={season:'26/27',updated_at:'2026-10-13',rows:[{player_id:'fm-1053679',club_id:10252,league:'Premier League',season:'26/27',rating:6.86,rated_matches:5,source_url:'https://www.sofascore.com/football/player/suzuki-zion/905351'}]}`,ctx);
  elements.search.value='Zion Suzuki';elements.week.value='2026-W42';
  vm.runInContext('render()',ctx);
  assert.ok(elements.summary.innerHTML.includes('6.86'));
  assert.ok(elements.summary.innerHTML.includes('Sofascore'));
  assert.ok(elements.summary.innerHTML.includes('5 rated matches'));
  assert.ok(elements.summary.innerHTML.includes('No record yet'));
  ctx.savedRecords=savedRecords;vm.runInContext('records=savedRecords',ctx);
  elements.search.value='';
});
test('fixture location shows actual city and stadium, with an honest missing-venue fallback',()=>{
  vm.runInContext(`venueData={venues:[{match_id:'5836864',city:'Burnley',stadium:'Turf Moor',source_url:'https://www.fotmob.com/matches/burnley-vs-charlton-athletic/2agfba#5836864'}]}`,ctx);
  assert.equal(vm.runInContext("fixtureVenue({match_id:'5836864'})",ctx),'Burnley / Turf Moor');
  assert.equal(vm.runInContext("fixtureVenue({match_id:'unknown',venue_timezone:'Europe/London'})",ctx),'Venue TBC');
});
test('summary uses published season totals and keeps them unchanged across report weeks',()=>{
 vm.runInContext(`sofascoreData={season:'26/27',updated_at:'2026-10-13',rows:[{player_id:'fm-1053679',club_id:10252,league:'Premier League',season:'26/27',rating:6.86,rated_matches:5,apps:6,minutes:450,goals:0,assists:0,source_url:'https://www.sofascore.com/football/player/suzuki-zion/905351'}]};totalsData={rows:sofascoreData.rows}`,ctx);
 elements.search.value='Zion Suzuki';elements.week.value='2026-W42';vm.runInContext('render()',ctx);
 assert.ok(elements.summary.innerHTML.includes('>450</td>'));
 assert.ok(elements.summary.innerHTML.includes('>6</td>'));
 assert.ok(elements.summary.innerHTML.includes('>0</td>'));
 assert.ok(elements.summary.innerHTML.includes('Season stats available'));
 elements.week.value='2026-W41';vm.runInContext('render()',ctx);
 assert.ok(elements.summary.innerHTML.includes('>450</td>'));
 assert.ok(elements.summary.innerHTML.includes('>6</td>'));
 elements.search.value='';
});
test('season appearances filter works in a future report week without weekly appearances',()=>{
 const savedRecords=vm.runInContext('records',ctx);
 vm.runInContext(`records=[];totalsData={rows:[{player_id:'fm-1053679',club_id:10252,league:'Premier League',season:'26/27',apps:6,minutes:450,goals:0,assists:0}]}`,ctx);
 elements.search.value='Zion Suzuki';elements.week.value='2026-W42';vm.runInContext("mode='appeared'",ctx);
 assert.equal(vm.runInContext('filtered().length',ctx),1);
 assert.equal(vm.runInContext('filtered()[0].ps.length',ctx),0);
 ctx.savedRecords=savedRecords;vm.runInContext("records=savedRecords;mode='all'",ctx);elements.search.value='';
});
test('completed-match feed survives CSV refresh and replaces duplicate archived records',()=>{
 const result=JSON.parse(vm.runInContext(`JSON.stringify(mergeMatchRecords([{match_id:'5836864',player_id:'jp-017',league:'EFL Championship',kickoff_local:'2026-10-13T19:45:00',minutes:null}], [{match_id:'5836864',player_id:'jp-017',league:'EFL Championship',kickoff_local:'2026-10-13T19:45:00',minutes:90,rating:7.1}]))`,ctx));
 assert.equal(result.length,1);assert.equal(result[0].minutes,90);assert.equal(result[0].week,'2026-W42');
});

test('UEFA previews require positive registration evidence regardless of matchday selection',()=>{const result=vm.runInContext(`(()=>{const p={player_id:'registered'},f={club_id:123,competition:'Champions League',kickoff_local:'2026-10-21T20:00:00'};const saved=seed.competition_eligibility;try{seed.competition_eligibility=[];if(eligibleForFixture(p,f))return false;seed.competition_eligibility=[{player_id:p.player_id,club_id:123,competition:f.competition,eligible:true,source_url:'https://www.uefa.com/squad/',valid_from:'2026-10-01',valid_until:'2027-01-31'}];return eligibleForFixture(p,f)&&!eligibleForFixture(p,{...f,competition:'Europa League'})&&eligibleForFixture(p,{...f,competition:'Championship'})}finally{seed.competition_eligibility=saved}})()`,ctx);assert.equal(result,true)});

test('European nonparticipant score renders under its competition within the domestic club filter',()=>{const saved=vm.runInContext('records',ctx);try{vm.runInContext(`records=[{match_id:'uefa-result',player_id:'fm-1053679',league:'Champions League',domestic_league:'Premier League',week:'2026-W42',club:'Aston Villa',club_id:10252,home:'Aston Villa',home_id:10252,away:'Viking',away_id:123,home_goals:2,away_goals:1,status:'Not in match squad',kickoff_local:'2026-10-21T20:00:00',source_url:'https://www.fotmob.com/matches/result'}];league='Premier League';mode='all'`,ctx);elements.search.value='Zion Suzuki';elements.week.value='2026-W42';vm.runInContext('render()',ctx);assert.ok(elements.content.innerHTML.includes('Champions League'));assert.ok(elements.content.innerHTML.includes('Not in match squad'));assert.ok(elements.content.innerHTML.includes('2 – 1'));}finally{ctx.savedRecords=saved;vm.runInContext("records=savedRecords;league='All leagues'",ctx);elements.search.value='';}});

test('Atsuki Ito season summary retains verified scoring totals across report weeks',()=>{vm.runInContext(`totalsData={rows:[{player_id:'fm-1227813',club_id:8559,league:'EFL Championship',season:'2026/2027',apps:4,minutes:157,goals:2,assists:0}]};league='EFL Championship';mode='all'`,ctx);elements.search.value='Atsuki Ito';elements.week.value='2026-W42';vm.runInContext('render()',ctx);assert.equal(vm.runInContext("seasonTotalValue(filtered()[0].p,'goals')",ctx),2);assert.ok(elements.summary.innerHTML.includes('>2</td>'));elements.week.value='2026-W43';vm.runInContext('render()',ctx);assert.equal(vm.runInContext("seasonTotalValue(filtered()[0].p,'goals')",ctx),2);elements.search.value='';vm.runInContext("league='All leagues'",ctx)});
test('previous matchday ignores report week but respects competition and player filters',()=>{
  const savedRecords=vm.runInContext('records',ctx),savedLeague=vm.runInContext('league',ctx),savedSearch=elements.search.value,savedWeek=elements.week.value;
  try {
    vm.runInContext(`records=[{player_id:'sample',match_id:'final',kickoff_local:'2026-10-19T20:00:00',source_url:'https://www.fotmob.com/matches/example',home_goals:2,away_goals:1,name_en:'Sample Player',club:'Sample Club',league:'Coupe de France',competition_type:'cup',competition_id:134},{player_id:'sample',match_id:'future',kickoff_local:'2026-10-20T20:00:00',source_url:'https://www.fotmob.com/matches/example',home_goals:2,away_goals:1}];league='Nonexistent league'`,ctx);
    elements.search.value='nonexistent player';elements.week.value='2026-W01';
    assert.equal(vm.runInContext("previousMatchday(new Date('2026-10-19T23:00:00Z'))",ctx),'2026-10-19');
    assert.equal(vm.runInContext("previousMatchday(new Date('2026-12-31T23:00:00Z'))",ctx),'2026-12-31');
    assert.equal(vm.runInContext("latestResultRows(new Date('2026-10-20T03:00:00Z')).length",ctx),0);
    vm.runInContext("league='All leagues'",ctx);elements.search.value='Sample Player';elements['competition-filter'].value='cup';
    assert.equal(vm.runInContext("latestResultRows(new Date('2026-10-20T03:00:00Z')).map(x=>x.match_id).join(',')",ctx),'final');
    vm.runInContext("league='cup:134'",ctx);
    assert.equal(vm.runInContext("latestResultRows(new Date('2026-10-20T03:00:00Z')).length",ctx),1);
    vm.runInContext("league='cup:133'",ctx);
    assert.equal(vm.runInContext("latestResultRows(new Date('2026-10-20T03:00:00Z')).length",ctx),0);
    vm.runInContext("league='All leagues'",ctx);
    elements['competition-filter'].value='league';
    assert.equal(vm.runInContext("latestResultRows(new Date('2026-10-20T03:00:00Z')).length",ctx),0);
    elements['competition-filter'].value='all';elements.search.value='nonexistent';
    assert.equal(vm.runInContext("latestResultRows(new Date('2026-10-20T03:00:00Z')).length",ctx),0);
    assert.ok(html.indexOf('id="today-panel"')<html.indexOf('id="stats"'));
    assert.match(html,/<details[^>]*id="database-toggle"[^>]*>/);
    assert.doesNotMatch(html,/<details[^>]*id="database-toggle"[^>]*\bopen(?:[\s=>])/);
  } finally {
    ctx.savedRecords=savedRecords;ctx.savedLeague=savedLeague;
    vm.runInContext('records=savedRecords;league=savedLeague',ctx);
    elements.search.value=savedSearch;elements.week.value=savedWeek;
  }
});
test('latest results require final score and source, and deduplicate player/match records',()=>{
  const savedRecords=vm.runInContext('records',ctx);
  try {
    vm.runInContext(`records=[{player_id:'sample',match_id:'final',kickoff_local:'2026-10-19T20:00:00',source_url:'https://www.fotmob.com/matches/example',home_goals:0,away_goals:0}];records.push({...records[0]},{...records[0],match_id:'unknown-score',home_goals:null},{...records[0],match_id:'unsourced',source_url:''})`,ctx);
    assert.equal(vm.runInContext("latestResultRows(new Date('2026-10-20T03:00:00Z')).length",ctx),1);
  } finally {ctx.savedRecords=savedRecords;vm.runInContext('records=savedRecords',ctx)}
});


test('domestic cup results render under their cup while keeping domestic league filters and season totals',()=>{
 const saved=vm.runInContext('({records,league,fixtureData,totalsData})',ctx);const oldWeek=elements.week.value,oldSearch=elements.search.value;
 try{vm.runInContext(`records=[{match_id:'cup-result',player_id:'fm-1053679',league:'EFL Cup',competition_id:133,competition_type:'cup',domestic_league:'Premier League',round:'4',week:'2026-W44',club:'Aston Villa',club_id:10252,home:'Aston Villa',home_id:10252,away:'Liverpool',away_id:8650,home_goals:1,away_goals:1,home_penalties:6,away_penalties:5,status:'Started',minutes:90,goals:0,rating:7.1,kickoff_local:'2026-10-28T20:00:00',source_url:'https://www.fotmob.com/matches/cup'}];league='Premier League';totalsData={rows:[{player_id:'fm-1053679',club_id:10252,league:'Premier League',apps:6,goals:0,minutes:450,assists:0}]};fixtureData={updated_at:'2026-10-29',fixtures:[{match_id:'cup-next',club_id:10252,competition:'EFL Cup',kickoff_local:'2026-10-30T20:00:00',kickoff_utc:'2026-10-30T20:00:00Z'}]}`,ctx);
 elements.search.value='Zion Suzuki';elements.week.value='2026-W44';elements['competition-filter'].value='cup';vm.runInContext('render()',ctx);
 assert.ok(elements.content.innerHTML.includes('EFL Cup'));assert.ok(elements.content.innerHTML.includes('1 – 1'));assert.ok(elements.content.innerHTML.includes('Penalties 6 – 5'));assert.ok(elements.content.innerHTML.includes('Round 4'));assert.equal(vm.runInContext('filtered()[0].ps.length',ctx),1);assert.equal(vm.runInContext("seasonTotalValue(filtered()[0].p,'apps')",ctx),6);assert.equal(vm.runInContext('scheduledRows().length',ctx),1);
 elements['competition-filter'].value='league';vm.runInContext('render()',ctx);assert.ok(!elements.content.innerHTML.includes('cup-result'));assert.equal(vm.runInContext('filtered()[0].ps.length',ctx),0);assert.equal(vm.runInContext('scheduledRows().length',ctx),0);
 }finally{ctx.savedCupState=saved;vm.runInContext('({records,league,fixtureData,totalsData}=savedCupState)',ctx);elements.week.value=oldWeek;elements.search.value=oldSearch;elements['competition-filter'].value='all'}
});
test('weekly CSV exports cup identity and shootout columns absent from the original league CSV',async()=>{
 const saved=vm.runInContext('records',ctx);try{vm.runInContext(`records=[{match_id:'cup-export',player_id:'sample',league:'EFL Cup',domestic_league:'Premier League',competition_id:133,competition_type:'cup',week:'2026-W44',home_penalties:6,away_penalties:5}]`,ctx);vm.runInContext("updateWeeklyDownload('2026-W44')",ctx);const csv=await(await fetch(elements.csvlink.href)).text();assert.ok(csv.includes('"domestic_league"'));assert.ok(csv.includes('"home_penalties"'));assert.ok(csv.includes('"EFL Cup"'));}finally{ctx.savedCupRecords=saved;vm.runInContext('records=savedCupRecords',ctx)}
});
