export default {
  "cli.version": "staffcheck {v}",
  "cli.usage": "Usage: staffcheck <command> [options]",
  "cli.unknown_command": "Unknown command: {cmd}",
  "cli.coming_later": "The {agent} adapter is coming in a later release. Use --agent git for now.",
  "risk.security": "Security-sensitive change: verify auth, secrets and input handling.",
  "risk.data": "Data/persistence change: check consistency, migrations and caching.",
  "risk.resilience": "Error-handling/resilience change: check retries, timeouts and swallowed errors.",
  "risk.dependency": "Dependency or infrastructure change: check necessity, version and supply chain.",
  "risk.business": "Core logic change: check it matches the intended behaviour.",
};
