// 玩法說明：內容直接從資料表產生（卡片、神明、新聞、小遊戲、稱號），改了數值這裡會跟著變。
import { CONFIG, ITEMS, GODS, NEWS, MINIS, STOCKS, POOR, CHARACTERS, QUESTS } from './data.js?v=428';
import { PERSONA } from './bot.js?v=428';
import { AWARDS } from './engine.js?v=428';

const AWARD_RULE = {
  used: '用最多張道具卡', laps: '繞最多圈', revive: '破產後在小遊戲拿第一復活',
  rent: '收最多過路費', paid: '付最多過路費', built: '蓋最多層樓', stock: '手上股票最值錢', goals: '搶到最多次目的地',
  minis: '小遊戲拿最多次第一', luck: '彩券和遊戲攤贏最多', dbl: '擲出最多次同點', jail: '放最多次颱風假', draws: '抽最多張籤詩或紅包', shop: '在便利商店買最多張道具卡', treat: '請客（請客卡、候選人掃街）花最多錢', poor: '被貧窮神搗蛋最多次',
  quiz: '籤詩或紅包的「台灣冷知識」答對最多題', duel: '骰子對決（道具卡或籤詩「狹路相逢」）贏最多次',
  dodge: '石虎的特長「躲貓貓」溜走最多次（要開角色特長）',
  lottos: '開最多張彩券（彩券行、刮刮樂、夢到明牌都算；標準局要 3 張、短局 2 張）', /* 第 295 輪 */
  spots: '停下來過最多個不同的景點（每滿 5 個會喀嚓拍一張；岔路口停一下不算）',
  blessed: '被好神（財神爺、土地公、媽祖、神農大帝…）附身最多次（標準局要 4 次、短局 2 次；壞神不算）', /* 第 316 輪 */
  steps: '一路走最多格（擲骰走、卡片叫你往前走或後退都算，傳送不算；標準局要 215 格、短局 95 格）', /* 第 328 輪 */
  trades: '買賣股票最多次（買一張、賣一張各算一次；要開股票，標準局要 15 次、短局 8 次）', /* 第 348 輪 */
  estate: '結束時手上的地最多（車站、抵押中的也算；標準局要 12 塊、短局 6 塊）', /* 第 362 輪 */
};
const row =(icon, name, desc) => `<div class="hrow"><b>${icon} ${name}</b><span>${desc}</span></div>`;
const sec = (title, body, open) => `<details class="hsec"${open ? ' open' : ''}><summary>${title}</summary>${body}</details>`;

// off＝這一局關掉了哪些玩法（遊戲中打開說明時傳進來），對應的段落標上「這局沒開」
const mark = (title, isOff) => (isOff ? title + '（這局沒開）' : title);
export function helpHTML(off = {}) {
  const L = CONFIG.levelNames;
  return `<h2>📖 玩法說明</h2>
  ${sec('🎲 怎麼玩、怎麼贏', `
    <p>輪流擲骰子環島。走到沒人的地可以買下來，別人停在你的地要付你過路費。</p>
    <p>🌱 第一次玩可以先開「新手局」（開局畫面的按鈕）：10 回合短局，先不玩股票、神明、新聞、個人任務、目的地與貧窮神。熟了再按一次就改回來。</p>
    <p>自己的地可以蓋房子：${L[1]} → ${L[2]} → ${L[3]}，越高過路費越貴；同一區的地全部買齊，整區過路費加倍（玩法設定可以開「🧩 簡單集滿」：3 塊一組的拿 2 塊就算）。</p>
    <p>標準局 ${CONFIG.maxRounds} 回合、短局 ${CONFIG.short.rounds} 回合，跑完比<b>總資產</b>（現金＋土地＋建築＋股票）。錢付不出來可以賣房子、抵押土地，還是不夠就破產。</p>
    <p>${off.slowBuild === false ? '<b>這局開了「慢慢蓋」：每塊地一回合只能升一級。</b>' : '開局的「玩法設定」可以加開「慢慢蓋」（每塊地一回合只能升一級），對新手比較溫和。'}</p>
    <p>${off.rich === false ? `<b>這局開了「富翁開局」：每人多帶 $${CONFIG.richCash} 起家。</b>` : `玩法設定也可以加開「💰 富翁開局」（每人多帶 $${CONFIG.richCash} 起家，一開始就能買地蓋房，節奏比較快）。`}</p>
    <p>🔥 最後衝刺：最後一輪所有過路費變 ${CONFIG.finalMult} 倍，領先的人也可能被翻盤。</p>
    <p>👥 組隊模式（玩法設定裡，只有 4 人局有效）：座位 1＋4 是紅隊、2＋3 是藍隊，隊友的地不用付過路費，最後比兩人總資產加總；一隊全破產就結束。</p>
    <p>每經過起點領 $${CONFIG.salary}，還會抽一張道具卡；剛好停在起點再加碼 $${CONFIG.startLandBonus}。</p>`, true)}
  ${sec('🗺️ 特別的格子', [
    row('🚉', '車站', '可以買，同一個人車站越多過路費越貴'),
    row('🏦', '銀行', `領現金一成的利息，最多 $${CONFIG.bankMax}`),
    row('🎟️', '彩券行', `花 $${CONFIG.lottoPrice} 買一張；頭獎從 $${Math.max(...CONFIG.lottoPrizes.map((x) => x[1]))} 起跳，每張沒中頭獎的彩券讓頭獎 +$${CONFIG.jackpotAdd}（最多 $${CONFIG.jackpotMax}），有人中了就重新起跳`),
    row('🎪', '遊戲攤', `猜骰子大小，猜對拿 $${CONFIG.gamePrize}（剛好 7 點算莊家贏）；也可以賭「兩顆同點」，中了拿 $${CONFIG.gameTwinPrize}`),
    row('🎋', '籤詩', `抽一張籤，有好有壞；抽到「台灣冷知識」要三選一，答對領 $${CONFIG.quizPrize}`),
    row('🧧', '紅包', '抽一張紅包，大多是領錢，偶爾要付錢；也可能被阿嬤考台灣冷知識'),
    row('⛩️', '廟', '先擲筊（擲到聖筊為止，只是好玩），身上有壞神就送走，不然請一位好神'),
    row('🏪', '便利商店', '三張道具卡挑一張用現金買；每次都有一張「今日特價」半價'),
    row('🌀', '颱風假', `被吹進去要休息一回合；也可以付 $${CONFIG.jailFee} 或用平安符馬上出來`),
    row('⛰️', '岔路', '走到路口可以選山路或海線'),
  ].join(''))}
  ${sec(`🃏 道具卡（手上最多 ${CONFIG.handMax} 張，一回合用一張）`, Object.values(ITEMS).map((c) => row(c.icon, c.name, c.desc)).join(''))}
  ${sec('🤖 電腦的個性', `<p>電腦對手依角色有不同打法：</p>${CHARACTERS.map((c) => row(c.icon, `${c.name}｜${PERSONA[c.id].name}`, `買地後至少留 $${PERSONA[c.id].buy}、蓋房後至少留 $${PERSONA[c.id].build}`)).join('')}<p>不分角色：踩到「差一塊就集滿」的那塊地，電腦會不顧預備金搶下來（湊自己的、或擋你的）；彩券頭獎累積到 $900 以上也會跟著買。簡單電腦不會這樣。</p>`)}
  ${sec(mark('🦸 角色特長', off.skills), `<p>每個角色有一個小優勢（折扣不會和土地公、建材降價疊加）。</p>${CHARACTERS.map((c) => row(c.icon, `${c.name}｜${c.skill}`, c.skillDesc)).join('')}`)}
  ${sec(mark('📜 個人任務', off.quests), `<p>開局每人抽一個任務，大家都看得到（玩家卡上有進度）。達成領 ${CONFIG.questPrize} 元，然後會再接一個新任務（第二個領 ${CONFIG.questPrize2} 元，一局最多 ${CONFIG.questMax} 個）；短局的門檻減半。</p>${Object.entries(QUESTS).map(([id, q]) => { const why = { goals: off.goal && '目的地', minis: off.minis && '小遊戲', blessed: off.gods && '神明附身', trades: off.stocks && '股票' }[id]; return row(q.icon, q.name, `${q.text(q.need)}${id === 'pranks' ? '（要指定對手的卡都算：烏龜卡、拆除卡、討紅包、颱風卡…；停留卡用在自己身上不算，被護身符擋下也算）' : ''}${why ? `（這局關掉${why}，不會抽到）` : ''}`); }).join('')}`)} <!-- 第 320 輪：相關玩法關掉的任務標出來 -->
  ${sec(mark('🙏 神明附身', off.gods), `<p>神明會出現在路上，走過去就附在你身上幾回合；遇到下一位會換掉。被附身過的神明（好的壞的都算）會收進這台裝置生涯紀錄的「神明圖鑑」，看看能不能把每一位都遇到。回合數從被附身的那一回合算起（那一回合也算一回合），所以寫「每回合開始」的神明如果是自己走路遇到的，要到下一回合開始才生效，會少一次。</p>${
    Object.values(GODS).map((g) => row(g.icon, `${g.name}${g.good ? '' : '（壞）'}`, `${g.desc}，${g.turns} 回合`)).join('')}`)}
  ${sec(mark('🎯 目的地與貧窮神', off.goal), `
    <p>棋盤上隨時有一個目的地，第一個走到或經過的人領 $${CONFIG.goalPrize}，然後換下一個目的地。</p>
    <p>這時離目的地最遠的人會被 ${POOR.icon}${POOR.name}纏上：每回合搗蛋一次（亂花你的錢、賤賣你的房子、弄丟你的卡）。帶著它從別人身邊走過，就能甩給對方。</p>`)}
  ${sec(mark('🎮 回合間小遊戲', off.minis), `<p>每跑完 ${CONFIG.miniEvery} 輪（短局 ${CONFIG.short.miniEvery} 輪）全員比一場，第一名領 $${CONFIG.miniPrize}，墊底的被${POOR.name}纏上；每第 ${CONFIG.miniBigEvery} 場是 🌟 大獎場，獎金加倍。同分時真人排在電腦前面。不想玩的款式，可以在開局畫面的「🎮 練習小遊戲」取消勾選「正式局會出現」。每次小遊戲開始前，總資產最後一名的人會收到「加油包」（一張道具卡）。破產的人會變成 👻 幽靈照樣參加：拿不到獎金，但幽靈第一次拿第一可以 🔥 浴火重生（帶 ${CONFIG.reviveCash} 元回到起點，每人一局限一次），之後再拿第一就換成作祟：總資產最高的人要繳 ${CONFIG.ghostHaunt} 元。</p>${
    Object.values(MINIS).map((m) => row(m.icon, m.name, m.desc)).join('')}`)}
  ${sec(mark('📰 新聞', off.news), `<p>每隔 ${CONFIG.newsEvery} 輪出一則，影響全場，也會帶動股價。</p>${
    Object.values(NEWS).map((n) => row(n.icon, n.name, `${n.desc}${n.rounds ? `（${n.rounds} 輪）` : ''}`)).join('')}`)}
  ${sec(mark('📈 股票', off.stocks), `
    <p>${STOCKS.map((x) => `${x.icon}${x.name}`).join('、')}${'零一二三四五六七八九十'[STOCKS.length] || STOCKS.length}家公司，每一輪開盤漲跌一次，平常在 $${CONFIG.stockBase} 上下。股市面板每家價錢下面有最近 8 次開盤的走勢小圖（▁～█，整段漲紅、跌綠）。</p>
    <p>輪到你時可以買賣，每回合最多 ${CONFIG.stockTrades} 次、每家最多持有 ${CONFIG.stockHold} 張。股票算進總資產。</p>`)}
  ${sec('🧠 台灣冷知識', `<p>籤詩或紅包抽到冷知識、小遊戲「快問快答」、主選單的「每日一題」都用同一個題庫。答對的題目會收進這台裝置的生涯紀錄「冷知識圖鑑」，看看你學會幾題。</p>`)}
  ${sec('🎖️ 終局稱號', `<p>純趣味，不影響名次。每個稱號只給唯一的第一名。結算畫面的「精彩時刻」還會寫出你的😤宿敵（整局收你最多過路費的人）。名次上面的「📰 環島日報」會挑這局最有戲的一件事當頭條（大逆轉、險勝、彩券頭獎、提早破產、最痛過路費…），按「📋 複製成績」也會一起帶上。</p>${AWARDS.map((a) => row(a.icon, a.name, AWARD_RULE[a.id] || '')).join('')}`)}
  ${sec('🕹️ 操作小技巧', [
    row('⌨️', '鍵盤', '空白鍵或 Enter＝擲骰子／結束回合；S＝切速度、M＝開關音效、H＝看說明'),
    row('⏩', '速度', '畫面右上的 1× 可以切 2×、4×、8×，電腦走很久時好用'),
    row('🔊', '音效', '遊戲中右上角可以關掉'),
    row('👆', '看格子', '點棋盤上任何一格看它的價錢和過路費；自己的地點了可以蓋房、抵押'),
    row('↩️', '按錯了', '同機模式下，剛剛蓋房、賣房、抵押、贖回、買賣股票按錯，可以按「↩️ 復原上一步」退回去（只能退一次，擲骰後就不能退）'),
    row('🦸', '選角色', '開局畫面點角色選單，下面的展示框會秀那個角色和他的特長；生涯紀錄可以收集每個角色的勝場'),
    row('👆', '戳角色', '點棋盤上的角色，他會彈一下、轉一圈跟你說句話（純好玩，不影響遊戲）'),
    row('🔁', '再來一局', '結算畫面可以用同樣的人和設定直接再開一局（連線時由房主按）'),
    row('📱', '房間 QR code', '朋友就在旁邊時，房主在房間畫面按「掃 QR code 加入」，朋友用手機相機掃一下就進來，不用傳連結'),
    row('😀', '連線表情', '連線時玩家卡上方有一排表情，點了大家都看得到'),
    row('⏰', '有人不在', '連線時輪到的人 40 秒沒動作，房主可以按「幫他走這一步」'),
    row('🎮', '練習', '開局畫面的「練習小遊戲」可以先練手感，還會告訴你贏過多少電腦'),
  ].join(''))}
  <p style="text-align:center"><button class="small" id="tipsreset">💡 重新顯示新手提示</button></p>
  <button class="primary" id="helpclose">關閉</button>`;
}
