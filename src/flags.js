const icons = import.meta.glob('../node_modules/flag-icons/flags/4x3/*.svg', {
  eager: true, query: '?url&no-inline', import: 'default'
})
export const flag = code => icons['../node_modules/flag-icons/flags/4x3/' + code + '.svg']
