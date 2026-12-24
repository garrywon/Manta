// Browser-only sample data. No bridge to the Windows helper.
const card = (id, name, type, description, ip = '') => ({
  id, index: id, name, type, description,
  status: ip ? 'Up' : 'Disconnected', defaultRoute: id === 26,
  config: {
    ipMode: ip ? 'manual' : 'auto', ip, mask: ip ? '255.255.255.0' : '',
    gateway: id === 26 ? '192.168.0.4' : '',
    dnsMode: id === 26 ? 'manual' : 'auto',
    primary: id === 26 ? '223.5.5.5' : '', secondary: id === 26 ? '119.29.29.29' : ''
  }
})

export const sample = [
  card(26, '以太网', 'ethernet', 'Realtek USB GbE Family Controller', '192.168.0.108'),
  card(22, 'WLAN', 'wifi', 'Intel(R) Dual Band Wireless-AC'),
  { ...card(27, 'Tailscale', 'virtual', 'Tailscale Tunnel', '100.64.0.2'), blocked: '此隧道由其他应用管理，仅供查看。' },
  card(25, 'vEthernet (Default Switch)', 'virtual', 'Hyper-V Virtual Ethernet Adapter', '172.22.208.1'),
  card(55, 'vEthernet (WSL (Hyper-V firewall))', 'virtual', 'Hyper-V Virtual Ethernet Adapter', '172.18.160.1'),
  card(20, '蓝牙网络连接', 'bluetooth', 'Bluetooth Device (Personal Area Network)')
]
