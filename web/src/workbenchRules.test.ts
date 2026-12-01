import { describe, expect, it } from "vitest";
// @ts-expect-error These ES modules also run directly from the static Pages site.
import { assess, inspect } from "../public/workbench/rules.mjs";

const sessions = ["2026-11-25","2026-11-27","2026-11-30","2026-12-01"];
const plan = {
  frame: "A", side: "long", entry: 100, entryLow: 100, entryHigh: 104,
  stop: 96, target: 112, minRR: 2, startDate: sessions[0], validSessions: 3, confirmed: true,
};
const input = { sessions, date: sessions[1], quote: 100, capital: 100000, riskPct: 0.5 };

describe("broker quote and actual exchange sessions", () => {
  it("waits below the trigger, measures a gap using the quote, and expires after the third session", () => {
    expect(assess(plan, {...input,quote:99})).toMatchObject({status:"等待觸發", shares:null});
    expect(assess(plan, {...input,quote:103})).toMatchObject({status:"R:R 不足", rr:9/7, shares:null});
    expect(assess(plan, {...input,date:sessions[2]})).toMatchObject({status:"符合入場條件", expires:sessions[2], shares:125});
    expect(assess(plan, {...input,date:sessions[3]})).toMatchObject({status:"已過期", shares:null});
    expect(assess(plan, {...input,date:"2026-11-26"}).status).toBe("非交易日");
    expect(assess(plan, {...input,sessions:sessions.slice(0,2)}).status).toBe("待交易日曆");
  });
  it("handles short trades, reduced B risk, lot sizes and the minimum risk fraction", () => {
    const short = {...plan,frame:"B",side:"short",stop:104,target:88,entryLow:96,entryHigh:100,sizeFactor:0.5,lotSize:10};
    expect(assess(short,input)).toMatchObject({status:"符合入場條件",shares:60,rr:3});
    expect(assess(short,{...input,quote:101}).status).toBe("等待觸發");
    expect(assess(short,{...input,quote:97}).status).toBe("R:R 不足");
    expect(assess(short,{...input,quote:105}).status).toBe("已觸及止損");
    expect(assess(short,{...input,quote:88}).status).toBe("已達目標");
    expect(assess(short,{...input,riskPct:0.24}).shares).toBeNull();
    expect(assess(short,{...input,riskPct:0.25}).shares).toBe(30);
    expect(assess(short,{...input,riskPct:1.01}).shares).toBeNull();
  });
  it("requires reviewed criteria, a usable plan, a quote and sufficient calendar", () => {
    expect(assess(null,input).status).toBe("無計劃");
    expect(assess({...plan,confirmed:false},input).status).toBe("待確認");
    expect(assess({...plan,minRR:null},input).status).toBe("計劃資料不足");
    expect(assess(plan,{...input,quote:""}).status).toBe("待報價");
    expect(assess(plan,{...input,sessions:[]}).status).toBe("待交易日曆");
    expect(assess({...plan,entryHigh:101,minRR:1},{...input,quote:102}).status).toBe("超出入場價帶");
  });
});

const sampleBar = {
  date:sessions[0], open:97, high:100, low:92, close:93, volume:1e6, lower:95, upper:105,
  ema10:100, ema20:101, ema50:100, plus:36, minus:24, week:null,
};
const evidence = {climaxDate:sessions[0],extendedRun:true,rangeExpansion:true,volumeExpansion:true};
const chart = {sessions,breadth:{}};
type Check = {label:string, status:string};
function wrrStatus(history: typeof sampleBar[],context = evidence) {
  const checks: Check[] = inspect("B",history,{market:"US",context},chart);
  expect(checks.some(item=>item.label.includes("週線 MACD"))).toBe(false);
  return checks.find(item=>item.label==="WRR · 低位反轉")?.status;
}
describe("frameworks", () => {
  it("requires a subsequent break, not a same-bar high or equality", () => {
    const first = {...sampleBar,date:sessions[1],close:97};
    const second = {...first,date:sessions[2]};
    expect(wrrStatus([sampleBar])).toBe("review");
    expect(wrrStatus([sampleBar,first,second])).toBe("fail");
    expect(wrrStatus([sampleBar,first,{...second,high:101}])).toBe("pass");
    expect(wrrStatus([sampleBar,first,second,{...second,date:sessions[3],high:102}])).toBe("fail");
    expect(wrrStatus([sampleBar,first,{...second,high:101}],{...evidence,extendedRun:false})).toBe("fail");
  });
  it("keeps JPY turnover and rank unknown without qualified sources, and DI cannot bypass neutral TI65", () => {
    const checks: Check[] = inspect("A",[sampleBar],{market:"JP",context:{ti65:1.0}},chart);
    const status = (label:string)=>checks.find(item=>item.label===label)?.status;
    expect(status("每日美元成交額（USD）")).toBe("missing");
    expect(status("全市場相對強度百分位")).toBe("missing");
    expect(status("TI65 與動能總判定")).toBe("blocked");
  });
});
