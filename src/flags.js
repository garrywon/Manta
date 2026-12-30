const icons = import.meta.glob('../node_modules/flag-icons/flags/4x3/*.svg', {
  eager: true, query: '?url&no-inline', import: 'default'
})
// Share only the icon. Region filters still distinguish tw from cn.
export const flag = code => icons['../node_modules/flag-icons/flags/4x3/' + (code === 'tw' ? 'cn' : code) + '.svg']
