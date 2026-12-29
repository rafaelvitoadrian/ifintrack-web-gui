CREATE TABLE IF NOT EXISTS agent_rate_limits (
  resource TEXT NOT NULL,
  window INTEGER NOT NULL,
  requests INTEGER NOT NULL,
  PRIMARY KEY (resource, window)
);
