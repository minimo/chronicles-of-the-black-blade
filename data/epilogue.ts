import type { Leaning } from '../game/systems/CosmicBalance'

/** 青銅喰いの依頼を果たした後に流れる結び。土地の傾きによって、間の一節が変わる */
export const EPILOGUE: { title: string, role: string, opening: string, land: Record<Leaning, string>, closing: (name: string) => string } = {
  title: '灯の残る夜',
  role: '結び',
  opening: '獣が倒れた夜、地の底の唸りが止んだ。\n村の者は灯を手に広場へ集まり、女神の足元に一つずつ供えていった。',
  land: {
    even: '灯は風に揺れながら、朝まで消えなかった。セナは久しぶりに、門の前で居眠りをした。\n畑には背丈の揃わない芽が出た。リウはそれを見て、今年はいい薬が煮えると笑った。',
    law: '灯は、風が吹いても揺れなかった。霜は昼になっても溶けず、石の間に新しい結晶が育った。\n人々は暖炉の火が揺れるのを確かめては、まだ大丈夫だと言い合っている。',
    chaos: '灯は、夜が更けるほど紫に変わっていった。夜ごと紫の靄が街道を越え、朝には道の曲がり方が少し違っている。\nセナは門の火を、一つから二つに増やした。'
  },
  closing: (name) => `${name}の名は、女神の前で語られるようになった。\n本人はそれを聞いていない。また一人、灰街道を歩いていたからだ。`
}
