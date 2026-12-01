export const frameworks = {
  A: [
    {
      title: '順勢條件',
      open: true,
      topics: [
        ['SMM 大市市寬', ['SMM 大市市寬'], [
          '健康牛市要求單季升 25% 檔數多於單季跌 25%，且 10 日 4% 升跌比率介乎 0.5–2。符合可做 Breakout 或 Retracement。',
        ]],
        ['方向與動能', ['+DI(14)', 'TI65'], [
          '+DI(14) > 30 且 +DI > −DI，或 TI65 > 1.05。TI65 = SMA(7) ÷ SMA(65)，介乎 0.95–1.05 屬無趨勢。',
        ]],
        ['週線 MACD', ['週線 MACD', '死兆星新高'], [
          '以已完成週線計算 MACD（3／10／16）。快線高於慢線且慢線向上，或柱由紅轉綠。股價創新高而週線慢線向下屬「死兆星新高」。',
        ]],
      ],
    },
  ],
  B: [
    {
      title: '快速 V 形反轉 · 前置規則',
      open: true,
      topics: [
        ['高潮確認與均值回歸', ['Climax Stop Point', '均值回歸參考'], [
          'B 只檢查個股高潮及反轉確認，跳過 SMM、+DI 門檻同週線 MACD。等 Climax Stop Point 同反轉動作出現先入場。',
          '目標一律係 20 EMA／Keltner 中線。弱勢股彈至 10 EMA 可先減倉。到價即走，免用長線移動止損。注碼比框架 A 細。',
        ]],
      ],
    },
    {
      title: '三大反轉形態',
      open: true,
      showMissing: false,
      topics: [
        ['WRR · 闊幅反轉', ['WRR'], [
          '三項前置條件缺一不可。先有明顯單邊延伸，再有波幅同成交量急擴，高潮棒收市完全喺 Keltner 通道外。中線係 20 EMA，上下軌係 20 EMA ± 2.5 × ATR。',
          '高位 Buying Climax：跌穿高潮棒低位才做淡，止損放高潮棒高位，目標 20 EMA。',
          '低位 Selling Climax：之後兩個交易日內升穿高潮棒高位才做多，逾期取消。止損放高潮棒低位，目標 20 EMA。',
        ]],
        ['Trap · 假突破陷阱', ['Bull／Bear Trap', 'Turtle Soup'], [
          '突破或跌穿平行區間後 2–4 日內收返區間。反轉越快、成交越大，反向爆發力越強。',
          'Bull Trap：跌返區間兼跌穿前日收市價才做淡，止損放當日高位。Bear Trap：壞消息急跌後跳返區間或帶量 Gap Up 才做多，止損放 Trap 低位。',
          'Turtle Soup／Plus One：創 20 日新低，前低至少喺 3–4 個交易日前。Day 1 或 Day 2 抽回前低，用 Buy Stop，止損放新低下方 1 tick，逾期未成交取消。',
        ]],
        ['Exhaustion Gap · 竭盡缺口', ['Exhaustion Gap'], [
          'Extended Run 尾段連續 3–4 日伴隨天量同向跳空。等高位長上影嘅 Climax Dot Point 或 Fill Gap 確認。高位做淡止損放最高點，目標 20 EMA。',
        ]],
      ],
    },
  ],
};
