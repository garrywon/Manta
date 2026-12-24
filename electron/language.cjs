const { english } = require('./english.mjs')
let useEnglish = false

function setLanguage(value) {
  useEnglish = value === 'en'
}

function tr(text) {
  return useEnglish ? english(text) : text
}

module.exports = { setLanguage, tr }
