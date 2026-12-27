// 真机翻译语种页顺序；展示名称与 Provider 的目标语言 code 分开（采集第 115~117 版）。
export const TRANSLATION_LANGUAGES = Object.freeze([
  ['zh-CN', '简体中文'], ['en', '英语'], ['ja', '日语'], ['th', '泰语'], ['hi', '印地语'], ['id', '印度尼西亚语'],
  ['zh-TW', '繁体中文'], ['fr', '法语'], ['es', '西班牙语'], ['pt', '葡萄牙语'], ['ko', '韩语'], ['vi', '越南语'],
  ['ru', '俄语'], ['de', '德语'], ['it', '意大利语'], ['ar', '阿拉伯语'], ['pl', '波兰语'], ['fil', '菲律宾语'],
  ['ms', '马来语'], ['tr', '土耳其语'], ['hu', '匈牙利语'], ['my', '缅甸语'], ['bn', '孟加拉语'], ['km', '高棉文'],
])

// 自动翻译语种页 20 项：不含英语 / 越南语 / 俄语 / 德语（FR-627）。
export const AUTO_TRANSLATION_LANGUAGES = Object.freeze(
  TRANSLATION_LANGUAGES.filter(([code]) => !['en', 'vi', 'ru', 'de'].includes(code)),
)
