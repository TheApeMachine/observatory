// Categories
// family picks the hue family in config.palette.families; accent picks one of its accents.
export const categories = [
    { id: "edge", name: "Clients & Edge", family: "edge", accent: 0 },
    { id: "traffic", name: "Traffic Management", family: "edge", accent: 1 },
    { id: "compute", name: "Compute", family: "compute", accent: 0 },
    { id: "caching", name: "Caching", family: "data", accent: 1 },
    { id: "databases", name: "Databases", family: "data", accent: 0 },
    { id: "messaging", name: "Messaging & Events", family: "flow", accent: 0 },
    { id: "storage", name: "Storage", family: "data", accent: 2 },
    { id: "processing", name: "Data Processing", family: "flow", accent: 1 },
    { id: "coordination", name: "Coordination", family: "platform", accent: 0 },
    {
      id: "security",
      name: "Security & Identity",
      family: "platform",
      accent: 1
    },
    { id: "observability", name: "Observability", family: "platform", accent: 2 },
    { id: "external", name: "External", family: "edge", accent: 2 },
    { id: "ai", name: "AI Inference & Agents", family: "ai", accent: 0 },
    { id: "ml", name: "ML Platform", family: "ai", accent: 1 }
  ];
  
  // State levels
  export const levels = {
    ok: { label: "Nominal", pattern: "Steady" },
    busy: { label: "Working", pattern: "Slow pulse" },
    warn: { label: "Degraded", pattern: "Blinking" },
    crit: { label: "Failing", pattern: "Rapid flash" },
    off: { label: "Offline", pattern: "Dark" }
  };
  
  // Protocols
  export const protocols = {
    tcp: {
      name: "TCP",
      layer: "Transport",
      note: "Reliable, ordered byte stream."
    },
    udp: {
      name: "UDP",
      layer: "Transport",
      note: "Connectionless datagrams with no delivery guarantee."
    },
    quic: {
      name: "QUIC",
      layer: "Transport",
      note: "Multiplexed streams over UDP with TLS 1.3 built in."
    },
    proxy: {
      name: "PROXY v2",
      layer: "Transport",
      note: "Header that preserves the client address through proxies."
    },
    mtls: {
      name: "mTLS",
      layer: "Security",
      note: "TLS where both sides present certificates."
    },
    https: { name: "HTTPS", layer: "Application", note: "HTTP/1.1 over TLS." },
    http2: {
      name: "HTTP/2",
      layer: "Application",
      note: "Multiplexed request streams over one TLS connection."
    },
    http3: {
      name: "HTTP/3",
      layer: "Application",
      note: "HTTP semantics carried over QUIC."
    },
    grpc: {
      name: "gRPC",
      layer: "Application",
      note: "Protobuf RPC over HTTP/2, unary or streaming."
    },
    graphql: {
      name: "GraphQL",
      layer: "Application",
      note: "Typed query language, usually POSTed over HTTPS."
    },
    websocket: {
      name: "WebSocket",
      layer: "Application",
      note: "Full-duplex messages after an HTTP upgrade."
    },
    sse: {
      name: "SSE",
      layer: "Application",
      note: "Server-Sent Events: one-way event stream over HTTP."
    },
    dns: {
      name: "DNS",
      layer: "Application",
      note: "Name queries over UDP or TCP port 53."
    },
    doh: {
      name: "DoH",
      layer: "Application",
      note: "DNS queries encrypted inside HTTPS (RFC 8484)."
    },
    bgp: {
      name: "BGP Anycast",
      layer: "Network",
      note: "One IP prefix advertised from many locations."
    },
    mqtt: {
      name: "MQTT 5",
      layer: "Messaging",
      note: "Lightweight pub/sub for constrained devices."
    },
    coap: {
      name: "CoAP",
      layer: "Messaging",
      note: "REST-style requests over UDP for low-power devices."
    },
    amqp: {
      name: "AMQP 0-9-1",
      layer: "Messaging",
      note: "Broker protocol with exchanges, queues, and acks."
    },
    kafka: {
      name: "Kafka",
      layer: "Messaging",
      note: "Binary protocol for partitioned, replicated logs."
    },
    resp: {
      name: "RESP3",
      layer: "Data",
      note: "Redis serialization protocol over TCP."
    },
    pgwire: {
      name: "PostgreSQL wire",
      layer: "Data",
      note: "Frontend/backend protocol v3."
    },
    mysql: {
      name: "MySQL protocol",
      layer: "Data",
      note: "Client/server protocol with prepared statements."
    },
    mongo: {
      name: "MongoDB wire",
      layer: "Data",
      note: "BSON documents in OP_MSG frames."
    },
    cql: {
      name: "CQL native",
      layer: "Data",
      note: "Cassandra Query Language binary protocol v5."
    },
    bolt: {
      name: "Bolt",
      layer: "Data",
      note: "Binary protocol for Cypher graph queries."
    },
    jdbc: {
      name: "JDBC / ODBC",
      layer: "Data",
      note: "Standard SQL client driver interfaces."
    },
    flight: {
      name: "Arrow Flight",
      layer: "Data",
      note: "Columnar record batches streamed over gRPC."
    },
    s3: {
      name: "S3 API",
      layer: "Storage",
      note: "Object REST API signed with SigV4."
    },
    nvmeof: {
      name: "NVMe/TCP",
      layer: "Storage",
      note: "NVMe commands carried over TCP fabrics."
    },
    iscsi: {
      name: "iSCSI",
      layer: "Storage",
      note: "SCSI block commands over TCP."
    },
    nfs: {
      name: "NFS v4.2",
      layer: "Storage",
      note: "POSIX file access over the network."
    },
    sftp: {
      name: "SFTP",
      layer: "Storage",
      note: "File transfer over an SSH session."
    },
    raft: {
      name: "Raft RPC",
      layer: "Control",
      note: "AppendEntries and RequestVote between voters."
    },
    xds: {
      name: "xDS",
      layer: "Control",
      note: "Envoy discovery APIs streamed over gRPC."
    },
    k8s: {
      name: "Kubernetes API",
      layer: "Control",
      note: "Declarative REST with watch streams."
    },
    oidc: {
      name: "OpenID Connect",
      layer: "Identity",
      note: "Identity layer on OAuth 2.0 with signed ID tokens."
    },
    oauth2: {
      name: "OAuth 2.0",
      layer: "Identity",
      note: "Delegated authorization with bearer tokens."
    },
    saml: {
      name: "SAML 2.0",
      layer: "Identity",
      note: "Signed XML assertions for enterprise SSO."
    },
    acme: {
      name: "ACME",
      layer: "Identity",
      note: "Automated certificate issuance (RFC 8555)."
    },
    smtp: {
      name: "SMTP",
      layer: "Application",
      note: "Mail submission and relay."
    },
    apns: {
      name: "APNs",
      layer: "Application",
      note: "Apple Push Notification service over HTTP/2."
    },
    fcm: {
      name: "FCM v1",
      layer: "Application",
      note: "Firebase Cloud Messaging HTTP v1 API."
    },
    otlp: {
      name: "OTLP",
      layer: "Telemetry",
      note: "OpenTelemetry traces, metrics, and logs over gRPC or HTTP."
    },
    promrw: {
      name: "Prometheus remote write",
      layer: "Telemetry",
      note: "Snappy-compressed samples POSTed in batches."
    },
    syslog: {
      name: "Syslog",
      layer: "Telemetry",
      note: "RFC 5424 log messages over TCP or TLS."
    },
    openai: {
      name: "OpenAI-compatible API",
      layer: "AI",
      note: "Chat-style JSON over HTTPS, streamed with SSE."
    },
    mcp: {
      name: "MCP",
      layer: "AI",
      note: "Model Context Protocol: JSON-RPC 2.0 over stdio or Streamable HTTP."
    },
    nccl: {
      name: "NCCL / RDMA",
      layer: "Compute",
      note: "GPU collectives over InfiniBand or RoCE."
    }
  };
  
  // Components
  // model.kind picks an archetype in components.js; a type's model fields override the component's.
  // Each state's values line up with the indicators list.
  export const components = [
    // Clients & Edge
    {
      id: "web-client",
      name: "Web Client",
      cat: "edge",
      summary:
        "Browser application that renders the interface and calls backend APIs.",
      model: { kind: "device", variant: "monitor", n: 4 },
      types: [
        {
          name: "Single-page app",
          note: "Ships a JavaScript bundle and renders every view in the browser.",
          traits: ["Client-side routing", "Hydrates state from API calls"],
          model: { n: 4 }
        },
        {
          name: "Server-rendered",
          note: "Receives HTML first, then hydrates interactive islands.",
          traits: ["Fast first paint", "Streams HTML in chunks"],
          model: { n: 3 }
        },
        {
          name: "Progressive web app",
          note: "Installable app whose service worker caches the shell.",
          traits: ["Works offline", "Background sync of queued writes"],
          model: { n: 5 }
        }
      ],
      states: [
        {
          name: "Interactive",
          level: "ok",
          note: "Shell loaded from cache; all 9 API calls resolved.",
          values: [1.2, 48]
        },
        {
          name: "Loading",
          level: "busy",
          note: "Fetching the 412 KB route chunk for /checkout.",
          values: [2.9, 120]
        },
        {
          name: "Degraded",
          level: "warn",
          note: "Retrying 4 failed API calls; showing cached prices.",
          values: [3.4, 310]
        },
        {
          name: "Offline",
          level: "off",
          note: "No network; service worker is serving the cached shell.",
          values: [0.8, 0]
        }
      ],
      indicators: [
        { name: "Largest Contentful Paint", unit: "s", max: 4 },
        { name: "Interaction to Next Paint", unit: "ms", max: 500 }
      ],
      actions: [
        {
          name: "Prefetch route",
          note: "Downloads the next likely view before the user navigates.",
          fx: "flush"
        },
        {
          name: "Retry request",
          note: "Replays a failed call with exponential backoff.",
          fx: "pulse"
        },
        {
          name: "Clear cache",
          note: "Drops stale entries from the service worker cache.",
          fx: "evict"
        }
      ],
      inputs: [
        {
          name: "Document & assets",
          note: "HTML, scripts, and styles from the CDN.",
          via: ["https", "http2", "http3"]
        },
        {
          name: "Live updates",
          note: "Server-pushed changes for open views.",
          via: ["websocket", "sse"]
        }
      ],
      outputs: [
        {
          name: "API request",
          note: "Reads and writes against the gateway.",
          via: ["https", "http2", "graphql"]
        },
        {
          name: "RUM beacon",
          note: "Real-user performance and error events.",
          via: ["https"]
        }
      ]
    },
    {
      id: "mobile-client",
      name: "Mobile Client",
      cat: "edge",
      summary: "Installed iOS or Android app that syncs with backend services.",
      model: { kind: "device", variant: "phone", n: 4 },
      types: [
        {
          name: "Native app",
          note: "Swift or Kotlin with platform UI and system APIs.",
          traits: ["Full device API access", "Separate codebase per platform"],
          model: { n: 4 }
        },
        {
          name: "Cross-platform app",
          note: "One codebase rendered natively through a framework bridge.",
          traits: ["Shared business logic", "Bridge overhead on hot paths"],
          model: { n: 3 }
        },
        {
          name: "Webview shell",
          note: "A native wrapper hosting a web app.",
          traits: [
            "Ships updates without store review",
            "Limited offline storage"
          ],
          model: { n: 2 }
        }
      ],
      states: [
        {
          name: "Foreground",
          level: "ok",
          note: "Active session on Wi-Fi; sync queue empty.",
          values: [340, 99.8]
        },
        {
          name: "Poor network",
          level: "warn",
          note: "3G-class link; requests batched and retried with backoff.",
          values: [1650, 99.7]
        },
        {
          name: "Crash loop",
          level: "crit",
          note: "Release 5.12.0 crashes on launch for 8.8% of sessions.",
          values: [0, 91.2]
        },
        {
          name: "Backgrounded",
          level: "off",
          note: "Suspended by the OS; a push notification can wake it.",
          values: [0, 99.8]
        }
      ],
      indicators: [
        { name: "Request latency p95", unit: "ms", max: 2000 },
        { name: "Crash-free sessions", unit: "%", max: 100 }
      ],
      actions: [
        {
          name: "Sync offline queue",
          note: "Uploads writes made while disconnected.",
          fx: "flush"
        },
        {
          name: "Refresh token",
          note: "Exchanges the refresh token for a new access token.",
          fx: "spin"
        },
        {
          name: "Report crash",
          note: "Sends the symbolicated stack trace on next launch.",
          fx: "broadcast"
        }
      ],
      inputs: [
        {
          name: "API response",
          note: "JSON or protobuf payloads from the backend.",
          via: ["https", "http2"]
        },
        {
          name: "Push notification",
          note: "Wake-up or alert delivered by the platform.",
          via: ["apns", "fcm"]
        }
      ],
      outputs: [
        {
          name: "API request",
          note: "Authenticated calls to the mobile gateway.",
          via: ["https", "http2", "grpc"]
        },
        {
          name: "Analytics event",
          note: "Batched product events every 30 s.",
          via: ["https"]
        }
      ]
    },
    {
      id: "iot-device",
      name: "IoT Device",
      cat: "edge",
      summary:
        "Constrained hardware that reports telemetry and accepts commands.",
      model: { kind: "device", variant: "sensor", n: 1 },
      types: [
        {
          name: "Sensor node",
          note: "Battery-powered device that wakes, reports, and sleeps.",
          traits: ["Reports every 5 min", "Sleeps between uplinks"],
          model: { n: 1 }
        },
        {
          name: "Edge gateway",
          note: "Mains-powered hub that bridges local radios to the cloud.",
          traits: ["Buffers readings during outages", "Runs local rules"],
          model: { n: 2 }
        },
        {
          name: "Actuator",
          note: "Device that changes the physical world, such as a valve or relay.",
          traits: ["Confirms each command", "Fails to a safe position"],
          model: { n: 1, mark: "bolt" }
        }
      ],
      states: [
        {
          name: "Reporting",
          level: "ok",
          note: "Uplinks arriving on schedule from a warehouse in Tilburg.",
          values: [86, 99.2]
        },
        {
          name: "Updating firmware",
          level: "busy",
          note: "OTA image 2.4.1 at 63%; reporting paused.",
          values: [71, 0]
        },
        {
          name: "Low battery",
          level: "warn",
          note: "Cell at 3.31 V; reporting interval stretched to 30 min.",
          values: [12, 97.8]
        },
        {
          name: "Disconnected",
          level: "crit",
          note: "No uplink for 18 min; 1,140 readings buffered.",
          values: [44, 0]
        }
      ],
      indicators: [
        { name: "Battery", unit: "%", max: 100 },
        { name: "Uplink success", unit: "%", max: 100 }
      ],
      actions: [
        {
          name: "Apply OTA update",
          note: "Writes the new image to the inactive slot and reboots.",
          fx: "flush"
        },
        {
          name: "Reboot",
          note: "Restarts the device after a watchdog fault.",
          fx: "pulse"
        },
        {
          name: "Resync clock",
          note: "Corrects drift from the network time source.",
          fx: "spin"
        }
      ],
      inputs: [
        {
          name: "Command",
          note: "Setpoint changes and configuration.",
          via: ["mqtt", "coap"]
        },
        {
          name: "Firmware image",
          note: "Signed binary fetched in chunks.",
          via: ["https"]
        }
      ],
      outputs: [
        {
          name: "Telemetry reading",
          note: "Temperature, humidity, and vibration samples.",
          via: ["mqtt", "coap"]
        },
        {
          name: "Heartbeat",
          note: "Liveness ping with battery level.",
          via: ["mqtt"]
        }
      ]
    },
    {
      id: "dns-resolver",
      name: "DNS Resolver",
      cat: "edge",
      summary: "Translates hostnames into addresses and caches the answers.",
      model: { kind: "beacon", top: "mast" },
      types: [
        {
          name: "Recursive resolver",
          note: "Walks the hierarchy from the root on behalf of clients.",
          traits: ["Caches by TTL", "Validates DNSSEC"]
        },
        {
          name: "Authoritative server",
          note: "Answers for the zones it owns.",
          traits: ["Serves zone records", "Anycast across regions"],
          model: { top: "dish" }
        },
        {
          name: "Stub forwarder",
          note: "Forwards queries to an upstream resolver.",
          traits: ["Minimal cache", "Split-horizon rules"]
        }
      ],
      states: [
        {
          name: "Resolving",
          level: "ok",
          note: "Answering 41,000 queries per second.",
          values: [94, 11]
        },
        {
          name: "Cold cache",
          level: "busy",
          note: "Restarted 4 min ago; warming from upstream.",
          values: [31, 68]
        },
        {
          name: "Upstream timeouts",
          level: "warn",
          note: "One root mirror dropping 12% of queries.",
          values: [88, 160]
        },
        {
          name: "SERVFAIL spike",
          level: "crit",
          note: "DNSSEC validation failing for 3 zones after a key rollover.",
          values: [62, 190]
        }
      ],
      indicators: [
        { name: "Cache hit ratio", unit: "%", max: 100 },
        { name: "Resolution time p95", unit: "ms", max: 200 }
      ],
      actions: [
        {
          name: "Flush cache",
          note: "Drops cached records for a name or zone.",
          fx: "evict"
        },
        {
          name: "Reload zone",
          note: "Reads the zone file and bumps its serial.",
          fx: "flush"
        },
        {
          name: "Roll DNSSEC keys",
          note: "Publishes the new key-signing key.",
          fx: "spin"
        }
      ],
      inputs: [
        {
          name: "Name query",
          note: "A, AAAA, CNAME, and SRV lookups.",
          via: ["dns", "doh"]
        }
      ],
      outputs: [
        {
          name: "Answer",
          note: "Records with remaining TTL.",
          via: ["dns", "doh"]
        },
        {
          name: "Upstream query",
          note: "Iterative lookups toward authoritative servers.",
          via: ["dns"]
        }
      ]
    },
    {
      id: "cdn",
      name: "CDN",
      cat: "edge",
      summary: "Network of edge caches that serves content close to users.",
      model: { kind: "globe", n: 3 },
      types: [
        {
          name: "Pull CDN",
          note: "Fetches from origin on the first miss, then caches.",
          traits: ["No upload step", "Origin sees cold misses"],
          model: { n: 3 }
        },
        {
          name: "Push CDN",
          note: "Assets are uploaded to the edge ahead of requests.",
          traits: ["Predictable hit ratio", "Deploy step required"],
          model: { n: 5 }
        },
        {
          name: "Edge compute",
          note: "Runs request handlers inside each point of presence.",
          traits: ["Personalizes at the edge", "Short CPU budgets"],
          model: { n: 7 }
        }
      ],
      states: [
        {
          name: "Serving",
          level: "ok",
          note: "312 points of presence healthy.",
          values: [96, 28]
        },
        {
          name: "Purging",
          level: "busy",
          note: "Purge of /static/* propagating to every PoP.",
          values: [71, 64]
        },
        {
          name: "Shield overloaded",
          level: "warn",
          note: "Frankfurt shield at 94% CPU; misses queueing.",
          values: [80, 140]
        },
        {
          name: "Origin unreachable",
          level: "crit",
          note: "Serving stale content for 41 min.",
          values: [58, 210]
        }
      ],
      indicators: [
        { name: "Cache hit ratio", unit: "%", max: 100 },
        { name: "Edge TTFB p50", unit: "ms", max: 300 }
      ],
      actions: [
        {
          name: "Purge path",
          note: "Invalidates cached objects by path or tag.",
          fx: "evict"
        },
        {
          name: "Prewarm assets",
          note: "Pushes a release build to every edge.",
          fx: "broadcast"
        },
        {
          name: "Shift traffic",
          note: "Steers a region to its secondary PoP.",
          fx: "shuffle"
        }
      ],
      inputs: [
        {
          name: "Content request",
          note: "Anycast routes users to the nearest PoP.",
          via: ["https", "http2", "http3", "bgp"]
        },
        {
          name: "Origin response",
          note: "Object plus Cache-Control headers.",
          via: ["https"]
        }
      ],
      outputs: [
        {
          name: "Cached response",
          note: "Object served from edge memory or disk.",
          via: ["https", "http2", "http3"]
        },
        {
          name: "Origin fetch",
          note: "Miss forwarded through the shield tier.",
          via: ["https"]
        }
      ]
    },
    {
      id: "waf",
      name: "WAF",
      cat: "edge",
      summary:
        "Web application firewall that inspects requests and blocks attacks.",
      model: { kind: "gate", n: 4 },
      types: [
        {
          name: "Managed ruleset",
          note: "Signature rules for injection, XSS, and traversal.",
          traits: ["OWASP Core Rule Set", "Anomaly scoring"],
          model: { n: 4 }
        },
        {
          name: "Bot management",
          note: "Scores clients by behavior and fingerprint.",
          traits: ["JavaScript challenges", "Verified-bot allowlist"],
          model: { n: 6 }
        },
        {
          name: "API schema enforcement",
          note: "Rejects requests that do not match the OpenAPI spec.",
          traits: ["Positive security model", "Blocks unknown fields"],
          model: { n: 2 }
        }
      ],
      states: [
        {
          name: "Enforcing",
          level: "ok",
          note: "Blocking matches across 214 active rules.",
          values: [1.8, 0.9]
        },
        {
          name: "Learning mode",
          level: "busy",
          note: "Logging matches without blocking for 7 days.",
          values: [0, 1.1]
        },
        {
          name: "Under attack",
          level: "warn",
          note: "Credential-stuffing burst from 2,300 IPs.",
          values: [14.6, 3.4]
        },
        {
          name: "False positives",
          level: "crit",
          note: "Rule 942100 blocking checkout form submissions.",
          values: [9.2, 1.0]
        }
      ],
      indicators: [
        { name: "Blocked requests", unit: "%", max: 20 },
        { name: "Inspection latency p99", unit: "ms", max: 10 }
      ],
      actions: [
        {
          name: "Block IP range",
          note: "Adds a CIDR to the deny list.",
          fx: "block"
        },
        {
          name: "Update ruleset",
          note: "Deploys the latest managed signatures.",
          fx: "flush"
        },
        {
          name: "Challenge client",
          note: "Serves a proof-of-work or JavaScript challenge.",
          fx: "pulse"
        }
      ],
      inputs: [
        {
          name: "HTTP request",
          note: "Headers, body, and client reputation.",
          via: ["https", "http2", "http3"]
        }
      ],
      outputs: [
        {
          name: "Allowed request",
          note: "Forwarded with a request ID header.",
          via: ["https", "http2"]
        },
        {
          name: "Security event",
          note: "Rule matches sent to the SIEM.",
          via: ["syslog", "https"]
        }
      ]
    },
    {
      id: "reverse-proxy",
      name: "Reverse Proxy",
      cat: "edge",
      summary:
        "Terminates client connections and forwards them to internal services.",
      model: { kind: "hub", n: 4, mark: "chevron" },
      types: [
        {
          name: "Static config proxy",
          note: "Routes from a config file reloaded on change.",
          traits: ["TLS termination", "Path rewrites"],
          model: { n: 4 }
        },
        {
          name: "Dynamic proxy",
          note: "Routes pushed from a control plane at runtime.",
          traits: ["Hot route updates", "Per-route retries"],
          model: { n: 6 }
        },
        {
          name: "Caching proxy",
          note: "Stores upstream responses and serves repeats.",
          traits: ["Stale-while-revalidate", "Request coalescing"],
          model: { n: 3 }
        }
      ],
      states: [
        {
          name: "Proxying",
          level: "ok",
          note: "6,200 open connections across 3 upstreams.",
          values: [0.1, 6200]
        },
        {
          name: "Reloading config",
          level: "busy",
          note: "Old workers draining; new routes live.",
          values: [0.2, 6100]
        },
        {
          name: "Upstream 502s",
          level: "warn",
          note: "orders-api resetting keepalive connections.",
          values: [3.1, 7900]
        },
        {
          name: "Connection limit",
          level: "crit",
          note: "worker_connections exhausted; new clients refused.",
          values: [4.8, 20000]
        }
      ],
      indicators: [
        { name: "Upstream errors", unit: "%", max: 5 },
        { name: "Open connections", unit: "", max: 20000 }
      ],
      actions: [
        {
          name: "Hot reload",
          note: "Applies new config without dropping connections.",
          fx: "spin"
        },
        {
          name: "Rewrite route",
          note: "Points a path prefix at a different upstream.",
          fx: "shuffle"
        },
        {
          name: "Drain connections",
          note: "Stops accepting and waits for in-flight requests.",
          fx: "block"
        }
      ],
      inputs: [
        {
          name: "Client request",
          note: "TLS terminated at the proxy.",
          via: ["https", "http2", "http3"]
        }
      ],
      outputs: [
        {
          name: "Upstream request",
          note: "Forwarded with X-Forwarded-For.",
          via: ["https", "http2", "grpc", "proxy"]
        },
        {
          name: "Access log",
          note: "One line per request with timing.",
          via: ["syslog"]
        }
      ]
    },
  
    // Traffic Management
    {
      id: "load-balancer",
      name: "Load Balancer",
      cat: "traffic",
      summary: "Spreads incoming connections across a pool of healthy backends.",
      model: { kind: "hub", n: 6 },
      types: [
        {
          name: "L4 (TCP/UDP)",
          note: "Forwards connections by 5-tuple without reading payloads.",
          traits: ["Sub-millisecond overhead", "TLS passthrough"],
          model: { n: 4 }
        },
        {
          name: "L7 (HTTP)",
          note: "Reads requests and routes by host, path, or header.",
          traits: ["Content-based routing", "Least-outstanding-requests"],
          model: { n: 8 }
        },
        {
          name: "Global (GSLB)",
          note: "Steers users between regions by DNS or anycast.",
          traits: ["Geo and latency routing", "Regional failover"],
          model: { n: 6, mark: "ring" }
        }
      ],
      states: [
        {
          name: "Healthy",
          level: "ok",
          note: "12 of 12 targets passing /healthz.",
          values: [18400, 2.1]
        },
        {
          name: "Scaling",
          level: "busy",
          note: "Registering 6 new targets from the autoscaler.",
          values: [41200, 3.4]
        },
        {
          name: "Target unhealthy",
          level: "warn",
          note: "3 of 12 targets failing; traffic shifted to the rest.",
          values: [22100, 7.8]
        },
        {
          name: "No healthy targets",
          level: "crit",
          note: "Returning 503 to every request.",
          values: [9300, 0.4]
        }
      ],
      indicators: [
        { name: "Active connections", unit: "", max: 60000 },
        { name: "Added latency p99", unit: "ms", max: 20 }
      ],
      actions: [
        {
          name: "Drain target",
          note: "Stops new connections to a backend and lets current ones finish.",
          fx: "block"
        },
        {
          name: "Rebalance",
          note: "Recomputes weights after a pool change.",
          fx: "shuffle"
        },
        {
          name: "Run health check",
          note: "Probes every target immediately.",
          fx: "pulse"
        }
      ],
      inputs: [
        {
          name: "Client connection",
          note: "Arrives on the listener port.",
          via: ["tcp", "udp", "https", "http2", "quic"]
        }
      ],
      outputs: [
        {
          name: "Forwarded request",
          note: "Sent to the chosen target.",
          via: ["tcp", "https", "http2", "grpc", "proxy"]
        },
        {
          name: "Health probe",
          note: "Every 5 s per target.",
          via: ["https", "tcp"]
        }
      ]
    },
    {
      id: "api-gateway",
      name: "API Gateway",
      cat: "traffic",
      summary:
        "Single entry point that authenticates, meters, and routes API calls.",
      model: { kind: "gate", n: 0, w: 2.4, mark: "hex" },
      types: [
        {
          name: "REST gateway",
          note: "Routes resource paths to services.",
          traits: ["Per-route auth policy", "Request validation"]
        },
        {
          name: "GraphQL federation",
          note: "Plans one query across many subgraphs.",
          traits: ["Query planning", "Field-level auth"],
          model: { mark: "diamond" }
        },
        {
          name: "gRPC-JSON transcoder",
          note: "Exposes gRPC services as JSON over HTTP.",
          traits: ["Mapping from proto annotations", "Streaming bridges"],
          model: { mark: "plus" }
        }
      ],
      states: [
        {
          name: "Routing",
          level: "ok",
          note: "142 routes across 31 services.",
          values: [8400, 0.6]
        },
        {
          name: "Peak load",
          level: "busy",
          note: "Black Friday traffic at 2.1× baseline.",
          values: [17300, 1.2]
        },
        {
          name: "Auth provider slow",
          level: "warn",
          note: "JWKS fetch timing out; using cached keys.",
          values: [6200, 4.1]
        },
        {
          name: "Route misconfigured",
          level: "crit",
          note: "/v2/orders returns 404 after deploy 4417.",
          values: [5100, 9.4]
        }
      ],
      indicators: [
        { name: "Requests per second", unit: "", max: 20000 },
        { name: "Rejected by policy", unit: "%", max: 10 }
      ],
      actions: [
        {
          name: "Apply quota",
          note: "Caps a consumer at its plan limit.",
          fx: "block"
        },
        {
          name: "Rotate API keys",
          note: "Issues new keys with an overlap window.",
          fx: "spin"
        },
        {
          name: "Publish route",
          note: "Deploys a new route version to every node.",
          fx: "flush"
        }
      ],
      inputs: [
        {
          name: "API call",
          note: "External requests with a bearer token.",
          via: ["https", "http2", "graphql", "websocket"]
        },
        {
          name: "Signing keys",
          note: "JWKS used to verify tokens.",
          via: ["oauth2", "oidc"]
        }
      ],
      outputs: [
        {
          name: "Service request",
          note: "Internal call with the caller identity attached.",
          via: ["grpc", "http2"]
        },
        {
          name: "Usage record",
          note: "Metered calls for billing.",
          via: ["kafka"]
        }
      ]
    },
    {
      id: "rate-limiter",
      name: "Rate Limiter",
      cat: "traffic",
      summary: "Admits or rejects requests to keep callers within their limits.",
      model: { kind: "basin", n: 5 },
      types: [
        {
          name: "Token bucket",
          note: "Allows bursts up to bucket size, refilled at a steady rate.",
          traits: ["Burst tolerant", "O(1) per check"],
          model: { n: 5 }
        },
        {
          name: "Sliding window",
          note: "Counts requests in a rolling time window.",
          traits: ["Smooth limits at boundaries", "More memory per key"],
          model: { n: 3 }
        },
        {
          name: "Concurrency limiter",
          note: "Caps in-flight requests instead of the rate.",
          traits: ["Adapts to latency", "Protects slow dependencies"],
          model: { n: 1 }
        }
      ],
      states: [
        {
          name: "Admitting",
          level: "ok",
          note: "Buckets mostly full; few rejections.",
          values: [0.4, 82]
        },
        {
          name: "Absorbing burst",
          level: "busy",
          note: "Batch client sending 900 requests at once.",
          values: [2.1, 31]
        },
        {
          name: "Throttling",
          level: "warn",
          note: "Free-tier keys hitting 60 req/min.",
          values: [12.8, 4]
        },
        {
          name: "Store unreachable",
          level: "crit",
          note: "Counter store timing out; failing open.",
          values: [0, 0]
        }
      ],
      indicators: [
        { name: "Throttled requests", unit: "%", max: 30 },
        { name: "Average bucket fill", unit: "%", max: 100 }
      ],
      actions: [
        {
          name: "Refill buckets",
          note: "Resets counters after an incident.",
          fx: "flush"
        },
        {
          name: "Tighten limit",
          note: "Lowers the rate for a noisy key.",
          fx: "compress"
        },
        {
          name: "Reject request",
          note: "Returns 429 with a Retry-After header.",
          fx: "block"
        }
      ],
      inputs: [
        {
          name: "Limit check",
          note: "Descriptor with key, route, and cost.",
          via: ["grpc", "https"]
        }
      ],
      outputs: [
        {
          name: "Allow or deny",
          note: "Decision with remaining quota.",
          via: ["grpc"]
        },
        {
          name: "Counter update",
          note: "Atomic increment with expiry.",
          via: ["resp"]
        }
      ]
    },
    {
      id: "circuit-breaker",
      name: "Circuit Breaker",
      cat: "traffic",
      summary: "Stops calling a failing dependency until it recovers.",
      model: { kind: "switch", n: 1 },
      types: [
        {
          name: "Count-based",
          note: "Trips after N failures in the last M calls.",
          traits: ["Simple thresholds", "Sensitive at low traffic"],
          model: { n: 1 }
        },
        {
          name: "Time-window",
          note: "Trips on failure rate within a sliding time window.",
          traits: ["Stable under varying load", "Minimum call volume"],
          model: { n: 2 }
        },
        {
          name: "Breaker with bulkhead",
          note: "Adds an isolated pool per dependency.",
          traits: ["Caps concurrent calls", "Contains slow calls"],
          model: { n: 3 }
        }
      ],
      states: [
        {
          name: "Closed",
          level: "ok",
          note: "Calls flowing; failure rate under the 50% threshold.",
          values: [0.8, 2400]
        },
        {
          name: "Half-open",
          level: "busy",
          note: "Letting 10 trial calls through.",
          values: [12, 40]
        },
        {
          name: "Degrading",
          level: "warn",
          note: "Failure rate climbing toward the trip point.",
          values: [34, 2100]
        },
        {
          name: "Open",
          level: "crit",
          note: "Short-circuiting for 30 s after 61% failures.",
          values: [61, 0]
        }
      ],
      indicators: [
        { name: "Failure rate", unit: "%", max: 100 },
        { name: "Calls per second", unit: "", max: 3000 }
      ],
      actions: [
        { name: "Trip breaker", note: "Forces the circuit open.", fx: "block" },
        {
          name: "Send trial call",
          note: "Lets one request test the dependency.",
          fx: "flush"
        },
        {
          name: "Reset",
          note: "Closes the circuit and clears counters.",
          fx: "shuffle"
        }
      ],
      inputs: [
        {
          name: "Outbound call",
          note: "A call wrapped by the breaker.",
          via: ["grpc", "https"]
        }
      ],
      outputs: [
        {
          name: "Guarded call",
          note: "Passed through while closed.",
          via: ["grpc", "https"]
        },
        {
          name: "Fallback response",
          note: "Cached or default value while open.",
          via: ["grpc"]
        }
      ]
    },
    {
      id: "service-mesh-sidecar",
      name: "Service Mesh Sidecar",
      cat: "traffic",
      summary:
        "Proxy beside each workload that handles identity, retries, and telemetry.",
      model: { kind: "tower", n: 2, h: 1.5, pod: true },
      types: [
        {
          name: "Envoy sidecar",
          note: "One proxy container per pod.",
          traits: ["Per-pod policy", "Memory cost per replica"]
        },
        {
          name: "Ambient node proxy",
          note: "A shared per-node tunnel handles L4 security.",
          traits: ["No sidecar injection", "Optional L7 waypoint"],
          model: { pod: false, n: 3 }
        },
        {
          name: "eBPF dataplane",
          note: "Kernel programs replace user-space proxying for L4.",
          traits: ["Lowest overhead", "Limited L7 features"],
          model: { n: 1 }
        }
      ],
      states: [
        {
          name: "Meshed",
          level: "ok",
          note: "All traffic on mTLS with SPIFFE identities.",
          values: [0.6, 100]
        },
        {
          name: "Config syncing",
          level: "busy",
          note: "Applying 214 xDS updates.",
          values: [0.7, 100]
        },
        {
          name: "Cert rotation failing",
          level: "warn",
          note: "Workload certificate expires in 40 min.",
          values: [0.6, 100]
        },
        {
          name: "Proxy crash loop",
          level: "crit",
          note: "Sidecar OOM-killed; pod traffic blackholed.",
          values: [0, 72]
        }
      ],
      indicators: [
        { name: "Added latency p50", unit: "ms", max: 5 },
        { name: "mTLS coverage", unit: "%", max: 100 }
      ],
      actions: [
        {
          name: "Rotate certificate",
          note: "Requests a fresh workload certificate.",
          fx: "spin"
        },
        {
          name: "Retry request",
          note: "Retries idempotent calls on 503.",
          fx: "pulse"
        },
        {
          name: "Inject fault",
          note: "Adds delay or aborts for chaos testing.",
          fx: "block"
        }
      ],
      inputs: [
        {
          name: "Inbound call",
          note: "Intercepted before it reaches the app.",
          via: ["mtls", "http2", "grpc"]
        },
        {
          name: "Mesh config",
          note: "Routes, clusters, and policies.",
          via: ["xds"]
        }
      ],
      outputs: [
        {
          name: "Outbound call",
          note: "Encrypted and load balanced.",
          via: ["mtls", "http2", "grpc"]
        },
        {
          name: "Telemetry",
          note: "Golden signals for every hop.",
          via: ["otlp"]
        }
      ]
    },
    // Compute
    {
      id: "app-server",
      name: "Application Server",
      cat: "compute",
      summary:
        "Long-running process that serves requests and runs business logic.",
      model: { kind: "tower", n: 4 },
      types: [
        {
          name: "Thread pool",
          note: "Each request holds a worker thread.",
          traits: ["Simple blocking code", "Pool size caps concurrency"],
          model: { n: 4 }
        },
        {
          name: "Event loop",
          note: "One thread multiplexes non-blocking I/O.",
          traits: ["High connection counts", "CPU work blocks the loop"],
          model: { n: 2, mark: "ring" }
        },
        {
          name: "Process per core",
          note: "A supervisor forks one worker per CPU.",
          traits: ["Isolation between workers", "Higher memory use"],
          model: { n: 6 }
        }
      ],
      states: [
        {
          name: "Serving",
          level: "ok",
          note: "24 instances behind the load balancer.",
          values: [41, 120]
        },
        {
          name: "Autoscaling",
          level: "busy",
          note: "Adding 8 instances; CPU target is 60%.",
          values: [78, 210]
        },
        {
          name: "GC pressure",
          level: "warn",
          note: "Old generation at 94%; 1.2 s pauses.",
          values: [92, 640]
        },
        {
          name: "Crash loop",
          level: "crit",
          note: "Exits on boot: DATABASE_URL missing.",
          values: [3, 1000]
        }
      ],
      indicators: [
        { name: "CPU", unit: "%", max: 100 },
        { name: "Request latency p95", unit: "ms", max: 1000 }
      ],
      actions: [
        {
          name: "Rolling restart",
          note: "Restarts instances one at a time.",
          fx: "shuffle"
        },
        { name: "Scale out", note: "Adds instances to the pool.", fx: "scale" },
        {
          name: "Capture heap dump",
          note: "Snapshots memory for analysis.",
          fx: "scan"
        }
      ],
      inputs: [
        {
          name: "HTTP request",
          note: "Routed by the load balancer.",
          via: ["https", "http2"]
        }
      ],
      outputs: [
        {
          name: "HTTP response",
          note: "Rendered page or JSON body.",
          via: ["https", "http2"]
        },
        {
          name: "Database query",
          note: "Pooled connections, 20 per instance.",
          via: ["pgwire", "mysql"]
        },
        {
          name: "Cache lookup",
          note: "Read-through for hot objects.",
          via: ["resp"]
        }
      ]
    },
    {
      id: "microservice",
      name: "Microservice",
      cat: "compute",
      summary:
        "Small, independently deployed service that owns one business capability.",
      model: { kind: "tower", n: 2, h: 1.4, mark: "hex" },
      types: [
        {
          name: "Stateless service",
          note: "Keeps no local state between requests.",
          traits: ["Scales horizontally", "Any replica can serve"]
        },
        {
          name: "Stateful service",
          note: "Owns a partition of data on local disk.",
          traits: ["Sticky routing by key", "Rebalances on scale"],
          model: { n: 3 }
        },
        {
          name: "Backend for frontend",
          note: "Shapes APIs for one client, such as mobile.",
          traits: ["Aggregates downstream calls", "Owned by the client team"],
          model: { mark: "chevron" }
        }
      ],
      states: [
        {
          name: "Healthy",
          level: "ok",
          note: "inventory-svc v3.8.0 on 6 replicas.",
          values: [1240, 0.2]
        },
        {
          name: "Canary rollout",
          level: "busy",
          note: "v3.8.1 receiving 10% of traffic.",
          values: [1310, 0.3]
        },
        {
          name: "Elevated errors",
          level: "warn",
          note: "Timeouts calling pricing-svc.",
          values: [980, 2.7]
        },
        {
          name: "Unavailable",
          level: "crit",
          note: "All replicas failing readiness.",
          values: [140, 9.6]
        }
      ],
      indicators: [
        { name: "Requests per second", unit: "", max: 5000 },
        { name: "Error rate", unit: "%", max: 10 }
      ],
      actions: [
        { name: "Deploy version", note: "Rolls out a new image.", fx: "flush" },
        { name: "Scale out", note: "Adds replicas.", fx: "scale" },
        {
          name: "Roll back",
          note: "Returns to the previous version.",
          fx: "replicate"
        }
      ],
      inputs: [
        {
          name: "RPC call",
          note: "Synchronous requests from peers.",
          via: ["grpc", "http2"]
        },
        {
          name: "Domain event",
          note: "Events it subscribes to.",
          via: ["kafka", "amqp"]
        }
      ],
      outputs: [
        {
          name: "RPC call",
          note: "Calls to downstream services.",
          via: ["grpc"]
        },
        {
          name: "Domain event",
          note: "Facts about changes it made.",
          via: ["kafka"]
        }
      ]
    },
    {
      id: "serverless-function",
      name: "Serverless Function",
      cat: "compute",
      summary:
        "Short-lived handler that the platform starts per event and scales to zero.",
      model: { kind: "shard" },
      types: [
        {
          name: "Request-driven",
          note: "Invoked synchronously by an HTTP route.",
          traits: ["Pay per invocation", "Cold starts on idle"]
        },
        {
          name: "Event-driven",
          note: "Invoked by queue, stream, or storage events.",
          traits: ["Batch per invocation", "Retries on failure"],
          model: { mark: "bolt" }
        },
        {
          name: "Edge function",
          note: "Runs in a V8 isolate at the CDN edge.",
          traits: ["Near-zero cold start", "Strict CPU limit"],
          model: { mark: "ring" }
        }
      ],
      states: [
        {
          name: "Warm",
          level: "ok",
          note: "84 concurrent executions, most on warm instances.",
          values: [84, 0.8]
        },
        {
          name: "Bursting",
          level: "busy",
          note: "Scaling to 910 concurrent executions.",
          values: [910, 11]
        },
        {
          name: "Throttled",
          level: "warn",
          note: "Account concurrency limit of 1,000 reached.",
          values: [1000, 4.2]
        },
        {
          name: "Timing out",
          level: "crit",
          note: "Hitting the 30 s timeout on payment-provider calls.",
          values: [312, 2.1]
        }
      ],
      indicators: [
        { name: "Concurrent executions", unit: "", max: 1000 },
        { name: "Cold starts", unit: "%", max: 20 }
      ],
      actions: [
        {
          name: "Provision concurrency",
          note: "Keeps instances initialized ahead of load.",
          fx: "scale"
        },
        {
          name: "Invoke",
          note: "Runs the handler once with a test event.",
          fx: "pulse"
        },
        {
          name: "Publish version",
          note: "Freezes code and config under an alias.",
          fx: "flush"
        }
      ],
      inputs: [
        {
          name: "Invocation event",
          note: "HTTP request or a batch of records.",
          via: ["https", "kafka", "amqp"]
        }
      ],
      outputs: [
        {
          name: "Return payload",
          note: "Response or batch result.",
          via: ["https"]
        },
        {
          name: "Logs and traces",
          note: "Flushed when the invocation ends.",
          via: ["otlp"]
        }
      ]
    },
    {
      id: "container-orchestrator",
      name: "Container Orchestrator",
      cat: "compute",
      summary:
        "Schedules containers onto machines and keeps them at the desired state.",
      model: { kind: "cluster", n: 9 },
      types: [
        {
          name: "Managed Kubernetes",
          note: "Cloud-run control plane with your node pools.",
          traits: ["Provider-run upgrades", "Node autoscaling"],
          model: { n: 9 }
        },
        {
          name: "Self-managed Kubernetes",
          note: "You run etcd, the API server, and upgrades.",
          traits: ["Full control", "Full operational load"],
          model: { n: 6 }
        },
        {
          name: "Serverless containers",
          note: "Runs pods without managing nodes.",
          traits: ["Per-pod billing", "No DaemonSets"],
          model: { n: 4 }
        }
      ],
      states: [
        {
          name: "Reconciled",
          level: "ok",
          note: "1,184 pods across 46 nodes match desired state.",
          values: [1184, 64]
        },
        {
          name: "Rolling out",
          level: "busy",
          note: "checkout-api: 18 of 40 pods updated.",
          values: [1209, 71]
        },
        {
          name: "Pending pods",
          level: "warn",
          note: "46 pods unschedulable: insufficient memory.",
          values: [1120, 97]
        },
        {
          name: "Control plane down",
          level: "crit",
          note: "API server unreachable; workloads run but nothing reschedules.",
          values: [1184, 64]
        }
      ],
      indicators: [
        { name: "Pods running", unit: "", max: 1500 },
        { name: "CPU requested", unit: "%", max: 100 }
      ],
      actions: [
        {
          name: "Schedule pod",
          note: "Binds a pod to the best-fit node.",
          fx: "shuffle"
        },
        {
          name: "Cordon and drain",
          note: "Evicts pods from a node before maintenance.",
          fx: "block"
        },
        { name: "Add nodes", note: "Grows the node pool.", fx: "scale" }
      ],
      inputs: [
        {
          name: "Desired state",
          note: "Deployments, services, and config maps.",
          via: ["k8s"]
        },
        {
          name: "Container image",
          note: "Pulled from an OCI registry.",
          via: ["https"]
        }
      ],
      outputs: [
        {
          name: "Lifecycle event",
          note: "Pod scheduled, killed, or restarted.",
          via: ["k8s"]
        },
        {
          name: "Cluster metrics",
          note: "Node and pod resource usage.",
          via: ["otlp", "promrw"]
        }
      ]
    },
    {
      id: "background-worker",
      name: "Background Worker",
      cat: "compute",
      summary:
        "Process that pulls jobs from a queue and runs them outside the request path.",
      model: { kind: "tower", n: 3, h: 1.8, mark: "chevron" },
      types: [
        {
          name: "Queue consumer",
          note: "Processes messages as they arrive.",
          traits: ["Acks after success", "Visibility timeout"]
        },
        {
          name: "Batch worker",
          note: "Processes a fixed set of records and exits.",
          traits: ["Checkpointed progress", "Runs on a schedule"],
          model: { n: 5 }
        },
        {
          name: "Long-running daemon",
          note: "Holds a lease and works continuously.",
          traits: ["Single active instance", "Graceful handoff"],
          model: { n: 2, mark: "ring" }
        }
      ],
      states: [
        {
          name: "Consuming",
          level: "ok",
          note: "16 workers keeping up with the image-resize queue.",
          values: [2400, 3]
        },
        {
          name: "Catching up",
          level: "busy",
          note: "Draining a 70,000-job backlog after a deploy.",
          values: [5600, 140]
        },
        {
          name: "Poison message",
          level: "warn",
          note: "Job 8813 failed 5 times and was parked.",
          values: [1800, 220]
        },
        {
          name: "Stalled",
          level: "crit",
          note: "Workers blocked on a database lock.",
          values: [0, 590]
        }
      ],
      indicators: [
        { name: "Jobs per minute", unit: "", max: 6000 },
        { name: "Queue lag", unit: "s", max: 600 }
      ],
      actions: [
        { name: "Retry job", note: "Requeues with backoff.", fx: "pulse" },
        {
          name: "Scale workers",
          note: "Adds consumers to the group.",
          fx: "scale"
        },
        {
          name: "Pause consumption",
          note: "Stops pulling new jobs.",
          fx: "block"
        }
      ],
      inputs: [
        {
          name: "Job message",
          note: "Payload plus attempt count.",
          via: ["amqp", "kafka", "resp"]
        }
      ],
      outputs: [
        {
          name: "Job result",
          note: "Writes outcome to the system of record.",
          via: ["pgwire", "https"]
        },
        {
          name: "Failed job",
          note: "Moved to the dead-letter queue.",
          via: ["amqp"]
        }
      ]
    },
    {
      id: "job-scheduler",
      name: "Job Scheduler",
      cat: "compute",
      summary: "Triggers work at set times or intervals.",
      model: { kind: "clock" },
      types: [
        {
          name: "Cron scheduler",
          note: "Fires jobs from cron expressions.",
          traits: ["Single timezone per job", "At-most-once by default"]
        },
        {
          name: "Distributed scheduler",
          note: "Leader-elected so one node fires each trigger.",
          traits: ["Survives node loss", "Lease-based leadership"]
        },
        {
          name: "Delayed-job queue",
          note: "Holds jobs until their run-at time.",
          traits: ["Per-job timestamps", "Millions of pending jobs"]
        }
      ],
      states: [
        {
          name: "On schedule",
          level: "ok",
          note: "Next trigger: nightly-invoices at 02:00 UTC.",
          values: [8600, 0.4]
        },
        {
          name: "Backfilling",
          level: "busy",
          note: "Replaying 3 missed days of reports.",
          values: [17900, 4]
        },
        {
          name: "Missed triggers",
          level: "warn",
          note: "7 jobs missed the 02:00 UTC window.",
          values: [8200, 38]
        },
        {
          name: "Leaderless",
          level: "crit",
          note: "No node holds the scheduler lease.",
          values: [0, 60]
        }
      ],
      indicators: [
        { name: "Jobs fired per hour", unit: "", max: 20000 },
        { name: "Trigger drift", unit: "s", max: 60 }
      ],
      actions: [
        {
          name: "Trigger now",
          note: "Fires a job outside its schedule.",
          fx: "pulse"
        },
        {
          name: "Backfill window",
          note: "Runs every missed interval in order.",
          fx: "spin"
        },
        {
          name: "Pause schedule",
          note: "Holds triggers until resumed.",
          fx: "block"
        }
      ],
      inputs: [
        {
          name: "Schedule definition",
          note: "Cron expression, timezone, and target.",
          via: ["https", "k8s"]
        }
      ],
      outputs: [
        {
          name: "Job dispatch",
          note: "Enqueues or launches the job.",
          via: ["amqp", "https", "k8s"]
        },
        {
          name: "Run record",
          note: "Start, end, and exit status.",
          via: ["pgwire"]
        }
      ]
    },
  
    // Caching
    {
      id: "cache",
      name: "Cache",
      cat: "caching",
      summary: "In-memory store that serves hot data faster than its source.",
      model: { kind: "tray", n: 4, mark: "bolt" },
      types: [
        {
          name: "Cache-aside",
          note: "The app reads the cache, then the database on a miss.",
          traits: ["App owns population", "Stale until TTL or invalidation"],
          model: { n: 4 }
        },
        {
          name: "Write-through",
          note: "Writes go to the cache and the database together.",
          traits: ["Cache always current", "Slower writes"],
          model: { n: 3 }
        },
        {
          name: "Write-back",
          note: "Writes land in the cache and flush to the database later.",
          traits: ["Fast writes", "Risk of loss before flush"],
          model: { n: 5 }
        },
        {
          name: "Write-around",
          note: "Writes skip the cache; reads populate it.",
          traits: ["Avoids caching write-once data", "First read is a miss"],
          model: { n: 2 }
        }
      ],
      states: [
        {
          name: "Warm",
          level: "ok",
          note: "6 shards, 48 GB used of 64 GB.",
          values: [93, 71]
        },
        {
          name: "Warming",
          level: "busy",
          note: "Cold after failover; hit ratio rising.",
          values: [48, 22]
        },
        {
          name: "Eviction storm",
          level: "warn",
          note: "maxmemory reached; evicting 9,000 keys/s.",
          values: [71, 99]
        },
        {
          name: "Shard failover",
          level: "crit",
          note: "Primary shard 3 down; replica promoting.",
          values: [39, 64]
        }
      ],
      indicators: [
        { name: "Hit ratio", unit: "%", max: 100 },
        { name: "Memory used", unit: "%", max: 100 }
      ],
      actions: [
        {
          name: "Evict keys",
          note: "Removes keys by pattern or LRU.",
          fx: "evict"
        },
        {
          name: "Warm from source",
          note: "Preloads hot keys from the database.",
          fx: "flush"
        },
        {
          name: "Reshard",
          note: "Moves hash slots between nodes.",
          fx: "shuffle"
        }
      ],
      inputs: [
        { name: "Get or set", note: "Key operations with TTL.", via: ["resp"] },
        {
          name: "Invalidation",
          note: "Change events that expire keys.",
          via: ["kafka", "resp"]
        }
      ],
      outputs: [
        {
          name: "Cached value",
          note: "Returned in under a millisecond.",
          via: ["resp"]
        },
        {
          name: "Backing-store write",
          note: "Write-through or deferred flush.",
          via: ["pgwire", "mysql"]
        }
      ]
    },
    {
      id: "session-store",
      name: "Session Store",
      cat: "caching",
      summary:
        "Holds authenticated user sessions so any server can serve any user.",
      model: { kind: "tray", n: 2, mark: "key" },
      types: [
        {
          name: "Replicated in-memory",
          note: "Primary with replicas in each zone.",
          traits: ["Sub-millisecond reads", "Async replication"]
        },
        {
          name: "Database-backed",
          note: "Sessions stored as rows with an expiry column.",
          traits: ["Durable", "Higher read latency"],
          model: { n: 3 }
        },
        {
          name: "Edge key-value",
          note: "Globally replicated store at the CDN edge.",
          traits: ["Reads near the user", "Eventually consistent writes"],
          model: { mark: "ring" }
        }
      ],
      states: [
        {
          name: "Serving",
          level: "ok",
          note: "318,400 active sessions.",
          values: [318400, 0.8]
        },
        {
          name: "Login peak",
          level: "busy",
          note: "Monday 09:00 CET sign-in wave.",
          values: [472000, 1.6]
        },
        {
          name: "Replica lag",
          level: "warn",
          note: "eu-west-1c replica 4 s behind.",
          values: [301200, 4.4]
        },
        {
          name: "Writes lost",
          level: "crit",
          note: "Failover lost 2 min of writes; users signed out.",
          values: [12400, 1.1]
        }
      ],
      indicators: [
        { name: "Active sessions", unit: "", max: 500000 },
        { name: "Read latency p99", unit: "ms", max: 10 }
      ],
      actions: [
        {
          name: "Revoke session",
          note: "Deletes a session on sign-out or compromise.",
          fx: "evict"
        },
        {
          name: "Extend TTL",
          note: "Slides expiry forward on activity.",
          fx: "flush"
        },
        {
          name: "Replicate",
          note: "Copies the session to another region.",
          fx: "replicate"
        }
      ],
      inputs: [
        {
          name: "Session lookup",
          note: "By opaque session ID from the cookie.",
          via: ["resp", "https"]
        }
      ],
      outputs: [
        {
          name: "Session record",
          note: "User ID, roles, and CSRF token.",
          via: ["resp"]
        },
        {
          name: "Expiry event",
          note: "Emitted when a session times out.",
          via: ["kafka"]
        }
      ]
    },
  
    // Databases
    {
      id: "relational-db",
      name: "Relational Database",
      cat: "databases",
      summary:
        "Stores rows in tables with schemas, joins, and ACID transactions.",
      model: { kind: "cylinder", n: 3 },
      types: [
        {
          name: "Single primary",
          note: "One writable node with a standby.",
          traits: ["Simple consistency", "Vertical scaling"],
          model: { n: 2 }
        },
        {
          name: "Primary + read replicas",
          note: "Reads spread across async replicas.",
          traits: ["Scales reads", "Replica reads may be stale"],
          model: { n: 4 }
        },
        {
          name: "Distributed SQL",
          note: "Ranges replicated with consensus across nodes.",
          traits: ["Scales writes", "Higher write latency"],
          model: { n: 5 }
        }
      ],
      states: [
        {
          name: "Healthy",
          level: "ok",
          note: "Primary in us-east-1a; 2 replicas in sync.",
          values: [9200, 40]
        },
        {
          name: "Vacuuming",
          level: "busy",
          note: "Autovacuum on orders (812 M rows).",
          values: [8100, 120]
        },
        {
          name: "Lock contention",
          level: "warn",
          note: "142 sessions waiting on a row lock in orders.",
          values: [3900, 380]
        },
        {
          name: "Failing over",
          level: "crit",
          note: "Primary lost; promoting replica 2.",
          values: [0, 4800]
        }
      ],
      indicators: [
        { name: "Queries per second", unit: "", max: 30000 },
        { name: "Replication lag", unit: "ms", max: 5000 }
      ],
      actions: [
        {
          name: "Run migration",
          note: "Applies a schema change online.",
          fx: "flush"
        },
        { name: "Vacuum", note: "Reclaims dead tuples.", fx: "compress" },
        {
          name: "Take snapshot",
          note: "Point-in-time backup to object storage.",
          fx: "replicate"
        }
      ],
      inputs: [
        {
          name: "SQL query",
          note: "Through a connection pooler.",
          via: ["pgwire", "mysql", "jdbc"]
        }
      ],
      outputs: [
        {
          name: "Result set",
          note: "Rows streamed to the client.",
          via: ["pgwire", "mysql"]
        },
        {
          name: "Change stream",
          note: "Row changes captured from the write-ahead log.",
          via: ["kafka"]
        }
      ]
    },
    {
      id: "document-db",
      name: "Document Database",
      cat: "databases",
      summary: "Stores flexible JSON-like documents indexed by any field.",
      model: { kind: "cylinder", n: 3, mark: "diamond" },
      types: [
        {
          name: "Replica set",
          note: "One primary and two secondaries.",
          traits: ["Automatic election", "Read preference per query"]
        },
        {
          name: "Sharded cluster",
          note: "Collections split by shard key.",
          traits: ["Horizontal writes", "Shard key is hard to change"],
          model: { n: 5 }
        },
        {
          name: "Serverless",
          note: "Capacity scales with request units.",
          traits: ["Pay per operation", "Throttles at quota"],
          model: { n: 2 }
        }
      ],
      states: [
        {
          name: "Healthy",
          level: "ok",
          note: "Working set fits in RAM.",
          values: [14200, 62]
        },
        {
          name: "Migrating chunks",
          level: "busy",
          note: "Balancer moving 38 chunks to shard 4.",
          values: [12800, 70]
        },
        {
          name: "Hot shard",
          level: "warn",
          note: "Monotonic shard key sends all inserts to shard 2.",
          values: [16900, 97]
        },
        {
          name: "No primary",
          level: "crit",
          note: "Election stalled; writes rejected.",
          values: [2100, 64]
        }
      ],
      indicators: [
        { name: "Operations per second", unit: "", max: 40000 },
        { name: "Working set in RAM", unit: "%", max: 100 }
      ],
      actions: [
        {
          name: "Add shard",
          note: "Joins a new replica set to the cluster.",
          fx: "scale"
        },
        {
          name: "Build index",
          note: "Creates a secondary index in the background.",
          fx: "scan"
        },
        {
          name: "Step down primary",
          note: "Hands the primary role to a secondary.",
          fx: "shuffle"
        }
      ],
      inputs: [
        {
          name: "Query",
          note: "Filters, projections, and aggregations.",
          via: ["mongo"]
        }
      ],
      outputs: [
        {
          name: "Documents",
          note: "Cursor batches of matching documents.",
          via: ["mongo"]
        },
        {
          name: "Change stream",
          note: "Ordered inserts, updates, and deletes.",
          via: ["mongo", "kafka"]
        }
      ]
    },
    {
      id: "key-value-store",
      name: "Key-Value Store",
      cat: "databases",
      summary: "Durable store that reads and writes values by exact key.",
      model: { kind: "cylinder", n: 2, mark: "key" },
      types: [
        {
          name: "In-memory with persistence",
          note: "Data in RAM, snapshotted to disk.",
          traits: ["Microsecond reads", "Dataset bounded by RAM"]
        },
        {
          name: "LSM-tree store",
          note: "Writes append to a log and compact later.",
          traits: ["Fast writes", "Compaction overhead"],
          model: { n: 3 }
        },
        {
          name: "Globally replicated",
          note: "Multi-region tables with conflict resolution.",
          traits: ["Local reads everywhere", "Last-writer-wins"],
          model: { n: 4 }
        }
      ],
      states: [
        {
          name: "Healthy",
          level: "ok",
          note: "128 partitions balanced.",
          values: [128000, 1.2]
        },
        {
          name: "Compacting",
          level: "busy",
          note: "Level-2 compaction rewriting 140 GB.",
          values: [96000, 3.8]
        },
        {
          name: "Hot key",
          level: "warn",
          note: "Key config:flags getting 40% of reads.",
          values: [181000, 11]
        },
        {
          name: "Partition unavailable",
          level: "crit",
          note: "Partition 77 has no in-sync replica.",
          values: [44000, 18]
        }
      ],
      indicators: [
        { name: "Operations per second", unit: "", max: 200000 },
        { name: "Read latency p99", unit: "ms", max: 20 }
      ],
      actions: [
        {
          name: "Compact",
          note: "Merges sorted runs and drops tombstones.",
          fx: "compress"
        },
        {
          name: "Rebalance partitions",
          note: "Moves partitions to even out load.",
          fx: "shuffle"
        },
        { name: "Expire keys", note: "Removes keys past their TTL.", fx: "evict" }
      ],
      inputs: [
        {
          name: "Get or put",
          note: "Single-key or batched operations.",
          via: ["resp", "grpc", "https"]
        }
      ],
      outputs: [
        {
          name: "Value",
          note: "Bytes plus version for optimistic writes.",
          via: ["resp", "grpc"]
        },
        {
          name: "Replication log",
          note: "Ordered writes shipped to replicas.",
          via: ["grpc"]
        }
      ]
    },
    {
      id: "wide-column-store",
      name: "Wide-Column Store",
      cat: "databases",
      summary: "Distributed table of rows with sparse, per-row column families.",
      model: { kind: "columns", n: 5 },
      types: [
        {
          name: "Leaderless ring",
          note: "Any replica accepts writes; tunable consistency.",
          traits: ["No single point of failure", "Read repair"]
        },
        {
          name: "Range-sharded",
          note: "Rows sorted by key and split into tablets.",
          traits: ["Efficient range scans", "Tablet splits on hot spots"],
          model: { n: 6 }
        },
        {
          name: "Time-partitioned",
          note: "One partition per entity per day.",
          traits: ["Bounded partition size", "TTL drops old data"],
          model: { n: 4 }
        }
      ],
      states: [
        {
          name: "Healthy",
          level: "ok",
          note: "9 nodes, replication factor 3.",
          values: [210000, 12]
        },
        {
          name: "Repair running",
          level: "busy",
          note: "Anti-entropy repair on keyspace events.",
          values: [180000, 34]
        },
        {
          name: "Tombstone overload",
          level: "warn",
          note: "Reads scanning 100,000 tombstones per query.",
          values: [150000, 160]
        },
        {
          name: "Nodes down",
          level: "crit",
          note: "2 of 9 nodes down; QUORUM writes failing for some ranges.",
          values: [96000, 88]
        }
      ],
      indicators: [
        { name: "Writes per second", unit: "", max: 400000 },
        { name: "Pending compactions", unit: "", max: 200 }
      ],
      actions: [
        {
          name: "Run repair",
          note: "Compares Merkle trees and syncs replicas.",
          fx: "scan"
        },
        { name: "Compact", note: "Merges SSTables.", fx: "compress" },
        {
          name: "Add node",
          note: "Streams token ranges to a new node.",
          fx: "scale"
        }
      ],
      inputs: [
        {
          name: "CQL query",
          note: "Partition-key lookups and range slices.",
          via: ["cql"]
        }
      ],
      outputs: [
        { name: "Rows", note: "Paged results.", via: ["cql"] },
        {
          name: "Hinted handoff",
          note: "Writes replayed to a recovered replica.",
          via: ["tcp"]
        }
      ]
    },
    {
      id: "graph-db",
      name: "Graph Database",
      cat: "databases",
      summary: "Stores nodes and relationships for fast multi-hop traversals.",
      model: { kind: "nodes", layout: "graph" },
      types: [
        {
          name: "Property graph",
          note: "Labeled nodes and edges with properties.",
          traits: ["Cypher or Gremlin", "Index-free adjacency"]
        },
        {
          name: "RDF triple store",
          note: "Subject-predicate-object triples.",
          traits: ["SPARQL queries", "Ontology reasoning"],
          model: { mark: "tri" }
        },
        {
          name: "Graph analytics engine",
          note: "In-memory graph for algorithms at scale.",
          traits: ["PageRank and community detection", "Batch loaded"],
          model: { mark: "star" }
        }
      ],
      states: [
        {
          name: "Healthy",
          level: "ok",
          note: "42 M nodes, 310 M relationships.",
          values: [6400, 3.1]
        },
        {
          name: "Bulk import",
          level: "busy",
          note: "Loading the nightly supplier graph.",
          values: [1200, 2.4]
        },
        {
          name: "Supernode hotspot",
          level: "warn",
          note: "A node with 4.2 M edges slowing traversals.",
          values: [3100, 7.8]
        },
        {
          name: "Cluster split",
          level: "crit",
          note: "Core members cannot form a majority.",
          values: [400, 1.2]
        }
      ],
      indicators: [
        { name: "Traversals per second", unit: "", max: 20000 },
        { name: "Average traversal depth", unit: "hops", max: 10 }
      ],
      actions: [
        {
          name: "Find shortest path",
          note: "Runs a weighted path search.",
          fx: "broadcast"
        },
        {
          name: "Rebuild index",
          note: "Reindexes a label and property.",
          fx: "scan"
        },
        {
          name: "Import batch",
          note: "Merges nodes and edges from CSV.",
          fx: "flush"
        }
      ],
      inputs: [
        {
          name: "Graph query",
          note: "Pattern matches and traversals.",
          via: ["bolt", "https"]
        }
      ],
      outputs: [
        {
          name: "Subgraph",
          note: "Matched paths and properties.",
          via: ["bolt"]
        },
        { name: "Change feed", note: "Node and edge mutations.", via: ["kafka"] }
      ]
    },
    {
      id: "time-series-db",
      name: "Time-Series Database",
      cat: "databases",
      summary:
        "Stores timestamped samples compressed for range queries and rollups.",
      model: { kind: "cylinder", n: 3, mark: "wave" },
      types: [
        {
          name: "Pull-based",
          note: "Scrapes targets on an interval.",
          traits: ["Detects dead targets", "Local storage per server"]
        },
        {
          name: "Push-based",
          note: "Clients send samples to the database.",
          traits: ["Works behind NAT", "Needs backpressure"],
          model: { n: 2 }
        },
        {
          name: "Columnar time series",
          note: "SQL over time-partitioned columns.",
          traits: ["High-cardinality friendly", "Joins with metadata"],
          model: { n: 4 }
        }
      ],
      states: [
        {
          name: "Ingesting",
          level: "ok",
          note: "2.1 M active series.",
          values: [820000, 2100000]
        },
        {
          name: "Downsampling",
          level: "busy",
          note: "Rolling 15 s samples into 5 min blocks.",
          values: [760000, 2100000]
        },
        {
          name: "Cardinality explosion",
          level: "warn",
          note: "Label user_id added to http_requests_total.",
          values: [1640000, 4900000]
        },
        {
          name: "WAL corrupted",
          level: "crit",
          note: "Write-ahead log segment 4412 unreadable.",
          values: [0, 2100000]
        }
      ],
      indicators: [
        { name: "Samples per second", unit: "", max: 2000000 },
        { name: "Active series", unit: "", max: 5000000 }
      ],
      actions: [
        {
          name: "Downsample",
          note: "Aggregates old samples into coarser blocks.",
          fx: "compress"
        },
        {
          name: "Drop series",
          note: "Deletes series that match a selector.",
          fx: "evict"
        },
        {
          name: "Snapshot",
          note: "Copies blocks to object storage.",
          fx: "replicate"
        }
      ],
      inputs: [
        {
          name: "Samples",
          note: "Timestamp, value, and labels.",
          via: ["promrw", "otlp"]
        }
      ],
      outputs: [
        {
          name: "Query result",
          note: "Range vectors for dashboards.",
          via: ["https"]
        },
        {
          name: "Remote read",
          note: "Raw samples for federation.",
          via: ["https", "grpc"]
        }
      ]
    },
    {
      id: "vector-db",
      name: "Vector Database",
      cat: "databases",
      also: ["ai"],
      summary: "Indexes embeddings for approximate nearest-neighbor search.",
      model: { kind: "lattice", n: 3 },
      types: [
        {
          name: "HNSW index",
          note: "Layered proximity graph held in memory.",
          traits: ["High recall at low latency", "Memory-hungry"]
        },
        {
          name: "IVF-PQ index",
          note: "Clustered lists with product-quantized vectors.",
          traits: ["Compact memory", "Lower recall"],
          model: { n: 2 }
        },
        {
          name: "DiskANN",
          note: "Graph index served from NVMe.",
          traits: ["Billions of vectors per node", "SSD-bound latency"],
          model: { n: 4 }
        }
      ],
      states: [
        {
          name: "Serving",
          level: "ok",
          note: "48 M vectors at 1,024 dimensions.",
          values: [97.8, 14]
        },
        {
          name: "Rebuilding index",
          level: "busy",
          note: "Rebuilding after 6 M upserts.",
          values: [97.8, 31]
        },
        {
          name: "Recall degraded",
          level: "warn",
          note: "20% of vectors inserted since the last build.",
          values: [88.4, 12]
        },
        {
          name: "Out of memory",
          level: "crit",
          note: "Index exceeds node RAM; queries swapping.",
          values: [97.8, 96]
        }
      ],
      indicators: [
        { name: "Recall@10", unit: "%", max: 100 },
        { name: "Query latency p95", unit: "ms", max: 100 }
      ],
      actions: [
        {
          name: "Rebuild index",
          note: "Rebuilds the graph from current vectors.",
          fx: "scan"
        },
        {
          name: "Upsert vectors",
          note: "Writes vectors with metadata.",
          fx: "flush"
        },
        {
          name: "Compact deletes",
          note: "Removes soft-deleted vectors.",
          fx: "compress"
        }
      ],
      inputs: [
        {
          name: "Similarity query",
          note: "Query vector, k, and metadata filters.",
          via: ["grpc", "https"]
        },
        { name: "Upsert", note: "Vectors with IDs and payloads.", via: ["grpc"] }
      ],
      outputs: [
        {
          name: "Nearest neighbors",
          note: "IDs, scores, and payloads.",
          via: ["grpc", "https"]
        }
      ]
    },
    {
      id: "search-index",
      name: "Search Index",
      cat: "databases",
      summary:
        "Inverted index that ranks documents by relevance to a text query.",
      model: { kind: "cards", n: 5 },
      types: [
        {
          name: "Full-text",
          note: "Tokenized inverted index with BM25 scoring.",
          traits: ["Stemming and synonyms", "Near-real-time refresh"]
        },
        {
          name: "Hybrid lexical + vector",
          note: "Fuses BM25 and vector scores.",
          traits: ["Reciprocal rank fusion", "Two indexes per document"],
          model: { n: 6 }
        },
        {
          name: "Faceted catalog",
          note: "Filters and counts by attribute.",
          traits: ["Aggregations per facet", "Merchandising rules"],
          model: { n: 4 }
        }
      ],
      states: [
        {
          name: "Green",
          level: "ok",
          note: "All primary and replica shards assigned.",
          values: [2300, 4]
        },
        {
          name: "Reindexing",
          level: "busy",
          note: "Rebuilding products-v7 with new analyzers.",
          values: [2100, 46]
        },
        {
          name: "Yellow",
          level: "warn",
          note: "4 replica shards unassigned.",
          values: [2400, 6]
        },
        {
          name: "Red",
          level: "crit",
          note: "2 primary shards missing; partial results.",
          values: [900, 290]
        }
      ],
      indicators: [
        { name: "Queries per second", unit: "", max: 10000 },
        { name: "Index freshness lag", unit: "s", max: 300 }
      ],
      actions: [
        {
          name: "Reindex",
          note: "Copies documents into a new index and swaps the alias.",
          fx: "scan"
        },
        {
          name: "Merge segments",
          note: "Combines small segments.",
          fx: "compress"
        },
        {
          name: "Add replica",
          note: "Raises the replica count.",
          fx: "replicate"
        }
      ],
      inputs: [
        {
          name: "Search query",
          note: "Text, filters, and sort.",
          via: ["https"]
        },
        {
          name: "Document to index",
          note: "From the change stream.",
          via: ["https", "kafka"]
        }
      ],
      outputs: [
        {
          name: "Ranked hits",
          note: "Scored documents with highlights.",
          via: ["https"]
        }
      ]
    },
    // Messaging & Events
    {
      id: "message-queue",
      name: "Message Queue",
      cat: "messaging",
      summary:
        "Buffers messages so one consumer processes each one, at its own pace.",
      model: { kind: "queue", n: 5 },
      types: [
        {
          name: "Point-to-point",
          note: "Each message goes to exactly one consumer.",
          traits: ["Competing consumers", "Per-message acks"]
        },
        {
          name: "Priority queue",
          note: "Higher-priority messages are delivered first.",
          traits: ["Priority levels 0-9", "Starvation risk for low priority"],
          model: { n: 4 }
        },
        {
          name: "Delay queue",
          note: "Messages become visible after a delay.",
          traits: ["Scheduled retries", "Per-message delay"],
          model: { n: 3 }
        }
      ],
      states: [
        {
          name: "Flowing",
          level: "ok",
          note: "12 consumers keeping the queue near empty.",
          values: [120, 3800]
        },
        {
          name: "Backlog building",
          level: "busy",
          note: "Producers at 2× consumer throughput.",
          values: [18400, 4100]
        },
        {
          name: "Consumers lagging",
          level: "warn",
          note: "Only 3 consumers connected.",
          values: [61000, 900]
        },
        {
          name: "Disk alarm",
          level: "crit",
          note: "Broker blocked publishers at 90% disk.",
          values: [98000, 0]
        }
      ],
      indicators: [
        { name: "Queue depth", unit: "", max: 100000 },
        { name: "Acks per second", unit: "", max: 10000 }
      ],
      actions: [
        { name: "Purge queue", note: "Deletes all ready messages.", fx: "evict" },
        {
          name: "Requeue unacked",
          note: "Returns in-flight messages to the queue.",
          fx: "shuffle"
        },
        {
          name: "Pause consumers",
          note: "Stops deliveries without disconnecting.",
          fx: "block"
        }
      ],
      inputs: [
        {
          name: "Publish",
          note: "Persistent messages with publisher confirms.",
          via: ["amqp"]
        }
      ],
      outputs: [
        {
          name: "Deliver",
          note: "Pushed to consumers within prefetch.",
          via: ["amqp"]
        },
        {
          name: "Dead letter",
          note: "Rejected or expired messages.",
          via: ["amqp"]
        }
      ]
    },
    {
      id: "pubsub-topic",
      name: "Pub/Sub Topic",
      cat: "messaging",
      summary: "Delivers a copy of every message to each subscription.",
      model: { kind: "fan", n: 4 },
      types: [
        {
          name: "Fan-out topic",
          note: "Every subscription receives every message.",
          traits: ["Decoupled consumers", "Independent acks"],
          model: { n: 4 }
        },
        {
          name: "Filtered subscriptions",
          note: "Subscriptions match on message attributes.",
          traits: ["Server-side filtering", "Less consumer work"],
          model: { n: 3 }
        },
        {
          name: "Ordered by key",
          note: "Messages with the same key arrive in order.",
          traits: ["Per-key ordering", "Head-of-line blocking per key"],
          model: { n: 5 }
        }
      ],
      states: [
        {
          name: "Delivering",
          level: "ok",
          note: "12 subscriptions acking normally.",
          values: [12, 38]
        },
        {
          name: "Fan-out spike",
          level: "busy",
          note: "Price update sent to 1.4 M subscribers.",
          values: [12, 210]
        },
        {
          name: "Slow subscriber",
          level: "warn",
          note: "analytics-sub holding 2 h of unacked messages.",
          values: [12, 760]
        },
        {
          name: "Push endpoint failing",
          level: "crit",
          note: "Webhook subscription returning 500.",
          values: [11, 980]
        }
      ],
      indicators: [
        { name: "Subscriptions", unit: "", max: 50 },
        { name: "Delivery latency p99", unit: "ms", max: 1000 }
      ],
      actions: [
        {
          name: "Broadcast",
          note: "Publishes one message to every subscription.",
          fx: "broadcast"
        },
        {
          name: "Seek to timestamp",
          note: "Replays a subscription from a point in time.",
          fx: "shuffle"
        },
        {
          name: "Detach subscription",
          note: "Stops delivery to one subscriber.",
          fx: "block"
        }
      ],
      inputs: [
        {
          name: "Publish",
          note: "Message with attributes and ordering key.",
          via: ["https", "grpc", "mqtt"]
        }
      ],
      outputs: [
        {
          name: "Push delivery",
          note: "POSTed to subscriber endpoints.",
          via: ["https"]
        },
        {
          name: "Pull delivery",
          note: "Streaming pull by subscriber clients.",
          via: ["grpc"]
        }
      ]
    },
    {
      id: "event-stream",
      name: "Event Stream",
      cat: "messaging",
      summary:
        "Append-only, partitioned log that consumers read and replay by offset.",
      model: { kind: "queue", log: true, n: 9 },
      types: [
        {
          name: "Partitioned log",
          note: "Topics split into ordered partitions.",
          traits: ["Ordering per partition", "Replay by offset"]
        },
        {
          name: "Tiered storage",
          note: "Old segments offloaded to object storage.",
          traits: ["Months of retention", "Slower historical reads"],
          model: { n: 7 }
        },
        {
          name: "Compacted topic",
          note: "Keeps only the latest value per key.",
          traits: ["Changelog for state", "Tombstones delete keys"],
          model: { n: 5 }
        }
      ],
      states: [
        {
          name: "Streaming",
          level: "ok",
          note: "96 partitions, replication factor 3.",
          values: [184, 1200]
        },
        {
          name: "Rebalancing",
          level: "busy",
          note: "Consumer group fraud-scorer reassigning partitions.",
          values: [140, 48000]
        },
        {
          name: "Consumer lag",
          level: "warn",
          note: "search-indexer 1.4 M messages behind.",
          values: [210, 1460000]
        },
        {
          name: "Under-replicated",
          level: "crit",
          note: "31 partitions below min.insync.replicas.",
          values: [96, 220000]
        }
      ],
      indicators: [
        { name: "Throughput", unit: "MB/s", max: 500 },
        { name: "Consumer lag", unit: "msgs", max: 2000000 }
      ],
      actions: [
        {
          name: "Reassign partitions",
          note: "Moves replicas between brokers.",
          fx: "shuffle"
        },
        {
          name: "Replay from offset",
          note: "Resets a consumer group to an earlier offset.",
          fx: "flush"
        },
        {
          name: "Compact log",
          note: "Removes superseded records per key.",
          fx: "compress"
        }
      ],
      inputs: [
        {
          name: "Produce",
          note: "Batched records with acks=all.",
          via: ["kafka"]
        }
      ],
      outputs: [
        {
          name: "Consume",
          note: "Fetches from the committed offset.",
          via: ["kafka"]
        },
        {
          name: "Tiered segment",
          note: "Closed segments offloaded.",
          via: ["s3"]
        }
      ]
    },
    {
      id: "dead-letter-queue",
      name: "Dead-Letter Queue",
      cat: "messaging",
      summary:
        "Holds messages that failed processing so they can be inspected and retried.",
      model: { kind: "queue", n: 2, mark: "cross" },
      types: [
        {
          name: "Per-queue DLQ",
          note: "Each source queue has its own dead-letter queue.",
          traits: ["Clear ownership", "Many queues to watch"]
        },
        {
          name: "Shared DLQ",
          note: "One queue collects failures from many sources.",
          traits: ["Single place to triage", "Needs source headers"],
          model: { n: 3 }
        },
        {
          name: "Parking lot",
          note: "Messages wait for manual review.",
          traits: ["Human approval to redrive", "Long retention"],
          model: { n: 1 }
        }
      ],
      states: [
        {
          name: "Empty",
          level: "ok",
          note: "No failed messages in 9 days.",
          values: [0, 0]
        },
        {
          name: "Redriving",
          level: "busy",
          note: "120 of 340 messages sent back to the source.",
          values: [340, 6]
        },
        {
          name: "Accumulating",
          level: "warn",
          note: "Schema change rejecting v2 payloads.",
          values: [4100, 31]
        },
        {
          name: "Retention expiring",
          level: "crit",
          note: "1,900 messages expire in 8 hours.",
          values: [9800, 160]
        }
      ],
      indicators: [
        { name: "Messages parked", unit: "", max: 10000 },
        { name: "Oldest message age", unit: "h", max: 168 }
      ],
      actions: [
        {
          name: "Redrive",
          note: "Sends messages back to their source queue.",
          fx: "flush"
        },
        {
          name: "Inspect message",
          note: "Reads headers, body, and failure reason.",
          fx: "scan"
        },
        {
          name: "Purge",
          note: "Deletes messages that cannot be fixed.",
          fx: "evict"
        }
      ],
      inputs: [
        {
          name: "Failed message",
          note: "Arrives after max receive count.",
          via: ["amqp", "kafka"]
        }
      ],
      outputs: [
        {
          name: "Redriven message",
          note: "Returned to the source with its attempt count reset.",
          via: ["amqp", "kafka"]
        }
      ]
    },
    {
      id: "notification-service",
      name: "Notification Service",
      cat: "messaging",
      summary:
        "Sends push, email, and SMS messages to users through delivery providers.",
      model: { kind: "beacon", top: "dish" },
      types: [
        {
          name: "Push",
          note: "Device notifications through platform gateways.",
          traits: ["Per-device tokens", "Collapse keys"]
        },
        {
          name: "Email",
          note: "Templated mail through an SMTP relay.",
          traits: ["DKIM and SPF alignment", "Bounce handling"],
          model: { mark: "diamond" }
        },
        {
          name: "SMS",
          note: "Text messages through carrier aggregators.",
          traits: ["Per-country sender rules", "Cost per segment"],
          model: { mark: "dot" }
        }
      ],
      states: [
        {
          name: "Sending",
          level: "ok",
          note: "Order updates delivering within 2 s.",
          values: [12600, 99.1]
        },
        {
          name: "Campaign burst",
          level: "busy",
          note: "Spring sale email to 3.2 M recipients.",
          values: [48200, 98.4]
        },
        {
          name: "Provider throttling",
          level: "warn",
          note: "APNs returning 429 Too Many Requests.",
          values: [7300, 92.6]
        },
        {
          name: "Sender blocked",
          level: "crit",
          note: "Mailbox providers blocking the sending domain.",
          values: [0, 61]
        }
      ],
      indicators: [
        { name: "Sent per minute", unit: "", max: 50000 },
        { name: "Delivery rate", unit: "%", max: 100 }
      ],
      actions: [
        {
          name: "Broadcast campaign",
          note: "Fans a template out to a segment.",
          fx: "broadcast"
        },
        {
          name: "Retry failed",
          note: "Resends soft-bounced messages.",
          fx: "pulse"
        },
        {
          name: "Suppress recipient",
          note: "Adds an address to the suppression list.",
          fx: "block"
        }
      ],
      inputs: [
        {
          name: "Notify request",
          note: "Template ID, recipient, and data.",
          via: ["https", "grpc", "amqp"]
        }
      ],
      outputs: [
        {
          name: "Push",
          note: "To iOS and Android devices.",
          via: ["apns", "fcm"]
        },
        { name: "Email", note: "Through the outbound relay.", via: ["smtp"] },
        {
          name: "Delivery receipt",
          note: "Delivered, bounced, or opened.",
          via: ["https"]
        }
      ]
    },
    {
      id: "webhook-dispatcher",
      name: "Webhook Dispatcher",
      cat: "messaging",
      summary:
        "Delivers signed event callbacks to endpoints that customers register.",
      model: { kind: "fan", n: 3 },
      types: [
        {
          name: "At-least-once",
          note: "Retries until a 2xx with exponential backoff.",
          traits: ["Idempotency keys required", "Up to 3 days of retries"]
        },
        {
          name: "Ordered per endpoint",
          note: "Sends one event at a time per endpoint.",
          traits: ["Strict ordering", "One slow endpoint blocks its queue"],
          model: { n: 2 }
        },
        {
          name: "Batched",
          note: "Groups events into one request.",
          traits: ["Fewer requests", "Higher latency"],
          model: { n: 5 }
        }
      ],
      states: [
        {
          name: "Delivering",
          level: "ok",
          note: "8,400 endpoints, median response 180 ms.",
          values: [99.4, 210]
        },
        {
          name: "Retrying",
          level: "busy",
          note: "A customer endpoint is in maintenance.",
          values: [97.1, 4800]
        },
        {
          name: "Endpoint disabled",
          level: "warn",
          note: "acme.example/hooks returned 410 Gone.",
          values: [94.2, 12600]
        },
        {
          name: "Signature mismatch",
          level: "crit",
          note: "Rotated secret not propagated; receivers reject events.",
          values: [12, 41000]
        }
      ],
      indicators: [
        { name: "Delivery success", unit: "%", max: 100 },
        { name: "Retry queue", unit: "", max: 50000 }
      ],
      actions: [
        { name: "Replay delivery", note: "Resends a past event.", fx: "flush" },
        {
          name: "Rotate signing secret",
          note: "Signs with both secrets during overlap.",
          fx: "spin"
        },
        {
          name: "Disable endpoint",
          note: "Stops sending to a failing URL.",
          fx: "block"
        }
      ],
      inputs: [
        {
          name: "Domain event",
          note: "Event type, payload, and tenant.",
          via: ["kafka", "amqp"]
        }
      ],
      outputs: [
        {
          name: "Signed POST",
          note: "JSON body with an HMAC-SHA256 signature header.",
          via: ["https"]
        }
      ]
    },
  
    // Storage
    {
      id: "object-storage",
      name: "Object Storage",
      cat: "storage",
      summary: "Stores files as immutable objects in buckets, addressed by key.",
      model: { kind: "crates", n: 6 },
      types: [
        {
          name: "Standard",
          note: "Frequently accessed objects with millisecond reads.",
          traits: ["11 nines durability", "Highest storage cost"]
        },
        {
          name: "Infrequent access",
          note: "Cheaper storage with a retrieval fee.",
          traits: ["30-day minimum", "Same latency"],
          model: { n: 4 }
        },
        {
          name: "Archive",
          note: "Cold storage restored on request.",
          traits: ["Hours to restore", "Lowest cost"],
          model: { n: 8 }
        }
      ],
      states: [
        {
          name: "Available",
          level: "ok",
          note: "1.24 PB across 410 buckets.",
          values: [21000, 1240]
        },
        {
          name: "Lifecycle transition",
          level: "busy",
          note: "Moving 90-day-old logs to archive.",
          values: [18000, 1240]
        },
        {
          name: "Throttled",
          level: "warn",
          note: "Returning 503 SlowDown on one key prefix.",
          values: [48000, 1240]
        },
        {
          name: "Region outage",
          level: "crit",
          note: "Primary region unavailable; replica is read-only.",
          values: [0, 1240]
        }
      ],
      indicators: [
        { name: "Requests per second", unit: "", max: 50000 },
        { name: "Stored", unit: "TB", max: 2000 }
      ],
      actions: [
        {
          name: "Replicate cross-region",
          note: "Copies new objects to a second region.",
          fx: "replicate"
        },
        {
          name: "Apply lifecycle",
          note: "Transitions or expires objects by age.",
          fx: "shuffle"
        },
        {
          name: "Delete version",
          note: "Removes one object version.",
          fx: "evict"
        }
      ],
      inputs: [
        {
          name: "Put or get object",
          note: "Single or multipart upload.",
          via: ["s3", "https"]
        }
      ],
      outputs: [
        {
          name: "Object",
          note: "Bytes with ETag and metadata.",
          via: ["s3", "https"]
        },
        {
          name: "Event notification",
          note: "ObjectCreated and ObjectRemoved events.",
          via: ["https", "amqp"]
        }
      ]
    },
    {
      id: "block-storage",
      name: "Block Storage",
      cat: "storage",
      summary:
        "Network-attached volumes that a single machine mounts like a local disk.",
      model: { kind: "rack", n: 5 },
      types: [
        {
          name: "Provisioned IOPS SSD",
          note: "Guaranteed IOPS for databases.",
          traits: ["Consistent latency", "Pay for IOPS"]
        },
        {
          name: "Throughput HDD",
          note: "Sequential throughput for logs and big data.",
          traits: ["Low cost per GB", "Poor random I/O"],
          model: { n: 3 }
        },
        {
          name: "Local NVMe",
          note: "Disks physically in the host.",
          traits: ["Lowest latency", "Lost when the host stops"],
          model: { n: 6, chips: true }
        }
      ],
      states: [
        {
          name: "Attached",
          level: "ok",
          note: "2 TB volume on db-primary-01.",
          values: [12000, 0.6]
        },
        {
          name: "Snapshotting",
          level: "busy",
          note: "Incremental snapshot 64% done.",
          values: [11200, 1.1]
        },
        {
          name: "Burst credits exhausted",
          level: "warn",
          note: "Throttled to the 3,000 IOPS baseline.",
          values: [3000, 9.8]
        },
        {
          name: "Volume impaired",
          level: "crit",
          note: "I/O suspended after a consistency check.",
          values: [0, 20]
        }
      ],
      indicators: [
        { name: "IOPS", unit: "", max: 80000 },
        { name: "I/O latency", unit: "ms", max: 20 }
      ],
      actions: [
        {
          name: "Snapshot",
          note: "Copies changed blocks to object storage.",
          fx: "replicate"
        },
        { name: "Resize", note: "Grows capacity online.", fx: "scale" },
        { name: "Detach", note: "Unmounts from its host.", fx: "block" }
      ],
      inputs: [
        {
          name: "Block I/O",
          note: "Reads and writes at 4 KB granularity.",
          via: ["nvmeof", "iscsi"]
        }
      ],
      outputs: [
        {
          name: "I/O completion",
          note: "Acknowledged after replication within the zone.",
          via: ["nvmeof", "iscsi"]
        },
        { name: "Snapshot", note: "Incremental blocks.", via: ["s3"] }
      ]
    },
    {
      id: "distributed-fs",
      name: "Distributed File System",
      cat: "storage",
      summary:
        "Shared file system spread across many machines with a single namespace.",
      model: { kind: "cluster", n: 4, tall: 1.2 },
      types: [
        {
          name: "Shared POSIX",
          note: "Many clients mount the same directories.",
          traits: ["File locking", "Metadata server bottleneck"]
        },
        {
          name: "Block-replicated",
          note: "Large files split into 128 MB blocks, replicated 3×.",
          traits: ["Data locality for compute", "Append-only writes"],
          model: { n: 9, tall: 1 }
        },
        {
          name: "Erasure-coded",
          note: "Data and parity chunks across failure domains.",
          traits: ["1.5× overhead instead of 3×", "CPU cost on rebuild"],
          model: { n: 6, tall: 1 }
        }
      ],
      states: [
        {
          name: "Healthy",
          level: "ok",
          note: "All placement groups active and clean.",
          values: [12, 63]
        },
        {
          name: "Rebalancing",
          level: "busy",
          note: "Backfilling data onto 3 new disks.",
          values: [8, 63]
        },
        {
          name: "Degraded",
          level: "warn",
          note: "212 placement groups below full replicas.",
          values: [9, 71]
        },
        {
          name: "Metadata server down",
          level: "crit",
          note: "Clients hang on open() and stat().",
          values: [0, 71]
        }
      ],
      indicators: [
        { name: "Throughput", unit: "GB/s", max: 40 },
        { name: "Capacity used", unit: "%", max: 100 }
      ],
      actions: [
        {
          name: "Rebalance",
          note: "Moves data onto new capacity.",
          fx: "shuffle"
        },
        { name: "Scrub", note: "Verifies checksums of stored data.", fx: "scan" },
        { name: "Snapshot", note: "Freezes a directory tree.", fx: "replicate" }
      ],
      inputs: [
        {
          name: "File operation",
          note: "Open, read, write, and rename.",
          via: ["nfs", "https"]
        }
      ],
      outputs: [
        {
          name: "File data",
          note: "Streamed from the nearest replica.",
          via: ["nfs"]
        },
        {
          name: "Replica write",
          note: "Pipelined to the next data node.",
          via: ["tcp"]
        }
      ]
    },
  
    // Data Processing
    {
      id: "batch-processor",
      name: "Batch Processor",
      cat: "processing",
      summary: "Runs large jobs over bounded datasets in parallel stages.",
      model: { kind: "pipeline", n: 3 },
      types: [
        {
          name: "MapReduce",
          note: "Map, shuffle, and reduce over files.",
          traits: ["Disk between stages", "Simple fault recovery"]
        },
        {
          name: "DAG engine",
          note: "Optimized stage graph with in-memory caching.",
          traits: ["Lazy evaluation", "Adaptive query execution"],
          model: { n: 4 }
        },
        {
          name: "Ephemeral cluster",
          note: "Cluster created per job and torn down after.",
          traits: ["No idle cost", "Startup delay"],
          model: { n: 2 }
        }
      ],
      states: [
        {
          name: "Running",
          level: "ok",
          note: "daily_revenue at stage 5 of 8.",
          values: [62, 240]
        },
        {
          name: "Shuffling",
          level: "busy",
          note: "Writing 1.8 TB of shuffle data.",
          values: [48, 240]
        },
        {
          name: "Data skew",
          level: "warn",
          note: "One task holds 38% of the shuffle.",
          values: [91, 240]
        },
        {
          name: "Failed",
          level: "crit",
          note: "Executor out of memory on stage 7.",
          values: [74, 0]
        }
      ],
      indicators: [
        { name: "Job progress", unit: "%", max: 100 },
        { name: "Executors", unit: "", max: 400 }
      ],
      actions: [
        {
          name: "Submit job",
          note: "Launches the job with its configuration.",
          fx: "flush"
        },
        {
          name: "Repartition",
          note: "Redistributes data across tasks.",
          fx: "shuffle"
        },
        {
          name: "Retry stage",
          note: "Reruns failed tasks of one stage.",
          fx: "pulse"
        }
      ],
      inputs: [
        {
          name: "Dataset",
          note: "Parquet files or a database snapshot.",
          via: ["s3", "jdbc"]
        }
      ],
      outputs: [
        {
          name: "Result dataset",
          note: "Partitioned output files.",
          via: ["s3"]
        },
        { name: "Job metrics", note: "Stage timings and spill.", via: ["otlp"] }
      ]
    },
    {
      id: "stream-processor",
      name: "Stream Processor",
      cat: "processing",
      summary: "Continuously transforms and aggregates unbounded event streams.",
      model: { kind: "pipeline", n: 3, flow: true, mark: "wave" },
      types: [
        {
          name: "Stateful streaming",
          note: "Per-key state with exactly-once checkpoints.",
          traits: ["Event-time windows", "Watermarks for late data"]
        },
        {
          name: "Micro-batch",
          note: "Processes small batches every few seconds.",
          traits: ["Simpler recovery", "Seconds of latency"],
          model: { flow: false }
        },
        {
          name: "Streaming SQL",
          note: "Continuous queries over streams.",
          traits: ["Declarative", "Materialized views"],
          model: { n: 4 }
        }
      ],
      states: [
        {
          name: "Processing",
          level: "ok",
          note: "Fraud features updating within 400 ms.",
          values: [184000, 8]
        },
        {
          name: "Checkpointing",
          level: "busy",
          note: "Snapshotting 220 GB of keyed state.",
          values: [171000, 34]
        },
        {
          name: "Backpressure",
          level: "warn",
          note: "Sink writes slower than the source.",
          values: [42000, 77]
        },
        {
          name: "Restarting",
          level: "crit",
          note: "Recovering from the last checkpoint after a task failure.",
          values: [0, 120]
        }
      ],
      indicators: [
        { name: "Records per second", unit: "", max: 500000 },
        { name: "Checkpoint duration", unit: "s", max: 120 }
      ],
      actions: [
        {
          name: "Take savepoint",
          note: "Snapshots state for an upgrade.",
          fx: "replicate"
        },
        {
          name: "Rescale",
          note: "Changes parallelism from a savepoint.",
          fx: "scale"
        },
        {
          name: "Advance watermark",
          note: "Closes windows waiting on late data.",
          fx: "flush"
        }
      ],
      inputs: [
        {
          name: "Event stream",
          note: "Partitions assigned to source tasks.",
          via: ["kafka"]
        }
      ],
      outputs: [
        {
          name: "Aggregates",
          note: "Windowed results as events.",
          via: ["kafka"]
        },
        {
          name: "Sink write",
          note: "Upserts to a table or files.",
          via: ["pgwire", "s3"]
        }
      ]
    },
    {
      id: "workflow-orchestrator",
      name: "Workflow Orchestrator",
      cat: "processing",
      summary:
        "Runs multi-step workflows in dependency order and retries failed steps.",
      model: { kind: "nodes", layout: "dag" },
      types: [
        {
          name: "DAG scheduler",
          note: "Tasks declared as a dependency graph.",
          traits: ["Scheduled runs", "Backfills by date"]
        },
        {
          name: "Durable execution",
          note: "Workflow code replays from an event history.",
          traits: ["Survives process crashes", "Deterministic code"],
          model: { mark: "ring" }
        },
        {
          name: "State machine",
          note: "JSON-defined states and transitions.",
          traits: ["Visual definition", "Per-transition pricing"],
          model: { mark: "diamond" }
        }
      ],
      states: [
        {
          name: "Running",
          level: "ok",
          note: "1,820 workflows in flight.",
          values: [1820, 0.4]
        },
        {
          name: "Backfill",
          level: "busy",
          note: "Replaying 30 days of etl_orders.",
          values: [4200, 0.6]
        },
        {
          name: "Stuck tasks",
          level: "warn",
          note: "212 tasks waiting on an expired worker lease.",
          values: [1910, 3.2]
        },
        {
          name: "Scheduler down",
          level: "crit",
          note: "No new tasks dispatched for 6 min.",
          values: [1820, 0]
        }
      ],
      indicators: [
        { name: "Running workflows", unit: "", max: 5000 },
        { name: "Task failure rate", unit: "%", max: 10 }
      ],
      actions: [
        {
          name: "Trigger run",
          note: "Starts a workflow with input.",
          fx: "flush"
        },
        {
          name: "Retry failed tasks",
          note: "Reruns failed tasks and their dependents.",
          fx: "pulse"
        },
        {
          name: "Pause workflow",
          note: "Stops scheduling new runs.",
          fx: "block"
        }
      ],
      inputs: [
        {
          name: "Trigger",
          note: "Schedule, API call, or upstream event.",
          via: ["https", "grpc"]
        }
      ],
      outputs: [
        {
          name: "Task dispatch",
          note: "Work sent to a task queue.",
          via: ["grpc", "amqp"]
        },
        {
          name: "History event",
          note: "Durable record of each step.",
          via: ["pgwire"]
        }
      ]
    },
    {
      id: "data-warehouse",
      name: "Data Warehouse",
      cat: "processing",
      summary:
        "Columnar analytics store for SQL queries over large historical data.",
      model: { kind: "silo" },
      types: [
        {
          name: "MPP warehouse",
          note: "Separate storage and elastic compute clusters.",
          traits: ["Scale compute per workload", "Credit-based billing"]
        },
        {
          name: "Lakehouse tables",
          note: "Open table format over object storage.",
          traits: ["Engines share one copy", "Time travel"],
          model: { mark: "ring" }
        },
        {
          name: "Real-time OLAP",
          note: "Ingests streams and answers in milliseconds.",
          traits: ["Sub-second dashboards", "Pre-aggregated rollups"],
          model: { mark: "bolt" }
        }
      ],
      states: [
        {
          name: "Querying",
          level: "ok",
          note: "44 queries on a medium warehouse.",
          values: [44, 6.2]
        },
        {
          name: "Loading",
          level: "busy",
          note: "Nightly load of 3.1 B rows.",
          values: [21, 14]
        },
        {
          name: "Queue saturated",
          level: "warn",
          note: "Month-end reports queued behind ad-hoc scans.",
          values: [200, 41]
        },
        {
          name: "Suspended",
          level: "crit",
          note: "Monthly compute budget exhausted.",
          values: [0, 0]
        }
      ],
      indicators: [
        { name: "Queries running", unit: "", max: 200 },
        { name: "Data scanned", unit: "TB/h", max: 50 }
      ],
      actions: [
        {
          name: "Load batch",
          note: "Copies staged files into a table.",
          fx: "flush"
        },
        { name: "Resize warehouse", note: "Changes compute size.", fx: "scale" },
        {
          name: "Recluster table",
          note: "Reorders data by clustering key.",
          fx: "shuffle"
        }
      ],
      inputs: [
        {
          name: "SQL query",
          note: "From BI tools and notebooks.",
          via: ["jdbc", "https", "flight"]
        },
        { name: "Batch load", note: "Staged Parquet files.", via: ["s3"] }
      ],
      outputs: [
        {
          name: "Result set",
          note: "Rows or Arrow batches.",
          via: ["jdbc", "flight"]
        }
      ]
    },
    {
      id: "data-lake",
      name: "Data Lake",
      cat: "processing",
      summary:
        "Raw and curated files in object storage, cataloged for many engines.",
      model: { kind: "basin", n: 4 },
      types: [
        {
          name: "Raw landing zone",
          note: "Data kept exactly as it arrived.",
          traits: ["Schema on read", "Cheap retention"],
          model: { n: 5 }
        },
        {
          name: "Curated tables",
          note: "Cleaned data in an open table format.",
          traits: ["ACID commits", "Schema evolution"],
          model: { n: 3 }
        },
        {
          name: "Governed lake",
          note: "Central catalog with column-level access.",
          traits: ["Fine-grained permissions", "Lineage tracking"],
          model: { n: 2, mark: "key" }
        }
      ],
      states: [
        {
          name: "Ingesting",
          level: "ok",
          note: "3.4 PB across 18,000 tables.",
          values: [3.4, 86000]
        },
        {
          name: "Compacting",
          level: "busy",
          note: "Merging small files in clickstream.",
          values: [3.4, 41000]
        },
        {
          name: "Small-file problem",
          level: "warn",
          note: "Streaming writers creating 188,000 files per hour.",
          values: [3.6, 188000]
        },
        {
          name: "Catalog unavailable",
          level: "crit",
          note: "Engines cannot resolve table locations.",
          values: [3.4, 0]
        }
      ],
      indicators: [
        { name: "Stored", unit: "PB", max: 10 },
        { name: "Files ingested per hour", unit: "", max: 200000 }
      ],
      actions: [
        {
          name: "Compact small files",
          note: "Rewrites files to about 512 MB.",
          fx: "compress"
        },
        {
          name: "Crawl schemas",
          note: "Infers and registers table schemas.",
          fx: "scan"
        },
        {
          name: "Expire snapshots",
          note: "Deletes old table versions.",
          fx: "evict"
        }
      ],
      inputs: [
        {
          name: "Raw files",
          note: "Exports, logs, and partner drops.",
          via: ["s3", "sftp"]
        }
      ],
      outputs: [
        {
          name: "Table scan",
          note: "Pruned by partition and statistics.",
          via: ["s3", "flight"]
        }
      ]
    },
    // Coordination
    {
      id: "service-registry",
      name: "Service Registry",
      cat: "coordination",
      summary:
        "Tracks which service instances are running and where to reach them.",
      model: { kind: "cards", n: 4 },
      types: [
        {
          name: "Client-side discovery",
          note: "Clients fetch instance lists and choose one.",
          traits: ["No extra hop", "Library in every client"]
        },
        {
          name: "DNS-based discovery",
          note: "Instances resolved through DNS records.",
          traits: ["Works with any client", "TTL delays changes"],
          model: { n: 3 }
        },
        {
          name: "Mesh control plane",
          note: "Endpoints pushed to sidecar proxies.",
          traits: ["Instant updates", "Requires the mesh"],
          model: { n: 5 }
        }
      ],
      states: [
        {
          name: "Synced",
          level: "ok",
          note: "2,410 instances of 188 services.",
          values: [2410, 3]
        },
        {
          name: "Deploy churn",
          level: "busy",
          note: "Several services rolling at once.",
          values: [2690, 11]
        },
        {
          name: "Stale entries",
          level: "warn",
          note: "Instances deregistered late after spot reclaims.",
          values: [2410, 64]
        },
        {
          name: "Partitioned",
          level: "crit",
          note: "Registry cluster lost quorum in one zone.",
          values: [1180, 100]
        }
      ],
      indicators: [
        { name: "Registered instances", unit: "", max: 5000 },
        { name: "Failing health checks", unit: "", max: 100 }
      ],
      actions: [
        {
          name: "Deregister instance",
          note: "Removes an instance immediately.",
          fx: "evict"
        },
        {
          name: "Push update",
          note: "Notifies watchers of membership changes.",
          fx: "broadcast"
        },
        {
          name: "Run health checks",
          note: "Re-probes every registered instance.",
          fx: "pulse"
        }
      ],
      inputs: [
        {
          name: "Register and heartbeat",
          note: "Instance metadata and TTL renewals.",
          via: ["https", "grpc"]
        }
      ],
      outputs: [
        {
          name: "Endpoint list",
          note: "Healthy instances for a service.",
          via: ["dns", "xds", "https"]
        }
      ]
    },
    {
      id: "config-store",
      name: "Config Store",
      cat: "coordination",
      summary:
        "Versioned store for runtime configuration that pushes changes to watchers.",
      model: { kind: "tower", n: 5, drawers: true, mark: "dot" },
      types: [
        {
          name: "Consistent key-value",
          note: "Linearizable keys with watch streams.",
          traits: ["Revisions on every write", "Small values only"]
        },
        {
          name: "Git-backed",
          note: "Config committed to a repository and synced.",
          traits: ["Review before change", "Full audit trail"],
          model: { n: 4 }
        },
        {
          name: "Dynamic config service",
          note: "Typed config with validation and rollout.",
          traits: ["Schema validation", "Staged rollout"],
          model: { n: 6 }
        }
      ],
      states: [
        {
          name: "Consistent",
          level: "ok",
          note: "Revision 812,446 on all members.",
          values: [8400, 0.6]
        },
        {
          name: "Rolling change",
          level: "busy",
          note: "Timeout change reaching 20% of fleets.",
          values: [8400, 4]
        },
        {
          name: "Watch storm",
          level: "warn",
          note: "A deploy reconnected 19,000 watchers at once.",
          values: [19100, 14]
        },
        {
          name: "Write quorum lost",
          level: "crit",
          note: "2 of 3 members unreachable; reads only.",
          values: [8400, 30]
        }
      ],
      indicators: [
        { name: "Watchers", unit: "", max: 20000 },
        { name: "Propagation time", unit: "s", max: 30 }
      ],
      actions: [
        {
          name: "Publish revision",
          note: "Writes a new revision and notifies watchers.",
          fx: "broadcast"
        },
        {
          name: "Roll back",
          note: "Restores the previous revision.",
          fx: "shuffle"
        },
        {
          name: "Compact history",
          note: "Discards revisions before a point.",
          fx: "compress"
        }
      ],
      inputs: [
        {
          name: "Config write",
          note: "Key, value, and expected revision.",
          via: ["grpc", "https"]
        }
      ],
      outputs: [
        {
          name: "Watch event",
          note: "Change notifications to subscribers.",
          via: ["grpc"]
        },
        { name: "Snapshot", note: "Full config at a revision.", via: ["https"] }
      ]
    },
    {
      id: "consensus-cluster",
      name: "Consensus Cluster",
      cat: "coordination",
      summary:
        "Group of voters that agree on an ordered log, even when some fail.",
      model: { kind: "ring", n: 5 },
      types: [
        {
          name: "3-voter Raft",
          note: "Tolerates 1 failure.",
          traits: ["Lowest write latency", "One failure budget"],
          model: { n: 3 }
        },
        {
          name: "5-voter Raft",
          note: "Tolerates 2 failures.",
          traits: ["Survives a zone loss", "Slower commits"],
          model: { n: 5 }
        },
        {
          name: "Multi-Raft",
          note: "Many Raft groups, one per data range.",
          traits: ["Scales writes", "Many leaders"],
          model: { n: 7 }
        }
      ],
      states: [
        {
          name: "Leader stable",
          level: "ok",
          note: "Node 2 leading term 41.",
          values: [6, 5]
        },
        {
          name: "Snapshotting",
          level: "busy",
          note: "Compacting the log to a 1.2 GB snapshot.",
          values: [14, 5]
        },
        {
          name: "Leader election",
          level: "warn",
          note: "Heartbeats missed; term 42 election in progress.",
          values: [180, 4]
        },
        {
          name: "Quorum lost",
          level: "crit",
          note: "Only 2 of 5 voters reachable; writes stopped.",
          values: [200, 2]
        }
      ],
      indicators: [
        { name: "Commit latency", unit: "ms", max: 200 },
        { name: "Healthy voters", unit: "", max: 5 }
      ],
      actions: [
        {
          name: "Transfer leadership",
          note: "Moves the leader to a chosen voter.",
          fx: "shuffle"
        },
        {
          name: "Snapshot log",
          note: "Truncates the log behind a snapshot.",
          fx: "replicate"
        },
        {
          name: "Add voter",
          note: "Joins a learner, then promotes it.",
          fx: "scale"
        }
      ],
      inputs: [
        {
          name: "Proposal",
          note: "A command to append to the log.",
          via: ["grpc", "raft"]
        }
      ],
      outputs: [
        {
          name: "Committed entry",
          note: "Applied after a majority acknowledges.",
          via: ["raft"]
        },
        {
          name: "Leader heartbeat",
          note: "Every 100 ms to followers.",
          via: ["raft"]
        }
      ]
    },
    {
      id: "distributed-lock",
      name: "Distributed Lock",
      cat: "coordination",
      summary:
        "Grants exclusive access to a resource across processes and machines.",
      model: { kind: "lock" },
      types: [
        {
          name: "Lease lock",
          note: "Lock held while its lease is renewed.",
          traits: ["Auto-release on crash", "Clock-independent TTL"]
        },
        {
          name: "Quorum lock",
          note: "Acquired on a majority of independent nodes.",
          traits: ["No single store", "Sensitive to clock drift"]
        },
        {
          name: "Fenced lock",
          note: "Each grant carries an increasing token.",
          traits: ["Storage rejects stale holders", "Needs fencing-aware storage"]
        }
      ],
      states: [
        {
          name: "Free-flowing",
          level: "ok",
          note: "340 locks held, short waits.",
          values: [340, 4]
        },
        {
          name: "Contended",
          level: "busy",
          note: "Workers queueing for jobs/reconcile.",
          values: [1210, 160]
        },
        {
          name: "Leases expiring early",
          level: "warn",
          note: "GC pauses outlasting the 10 s TTL.",
          values: [1180, 620]
        },
        {
          name: "Split brain",
          level: "crit",
          note: "Two holders for one lock; fencing rejected stale writes.",
          values: [1400, 940]
        }
      ],
      indicators: [
        { name: "Locks held", unit: "", max: 2000 },
        { name: "Acquire wait p95", unit: "ms", max: 1000 }
      ],
      actions: [
        {
          name: "Acquire",
          note: "Takes the lock or waits in line.",
          fx: "compress"
        },
        {
          name: "Renew lease",
          note: "Extends the TTL while work continues.",
          fx: "pulse"
        },
        {
          name: "Revoke",
          note: "Forces release from a dead holder.",
          fx: "block"
        }
      ],
      inputs: [
        {
          name: "Acquire request",
          note: "Lock name, holder ID, and TTL.",
          via: ["grpc", "resp"]
        }
      ],
      outputs: [
        {
          name: "Grant",
          note: "Lease ID and fencing token.",
          via: ["grpc", "resp"]
        }
      ]
    },
    {
      id: "feature-flag-service",
      name: "Feature Flag Service",
      cat: "coordination",
      summary: "Turns features on or off per user or segment without a deploy.",
      model: { kind: "switch", n: 4 },
      types: [
        {
          name: "Boolean flags",
          note: "Simple on/off switches.",
          traits: ["Kill switches", "Instant rollback"],
          model: { n: 3 }
        },
        {
          name: "Percentage rollout",
          note: "Exposes a feature to a growing share of users.",
          traits: ["Sticky bucketing by user", "Gradual ramp"],
          model: { n: 4 }
        },
        {
          name: "Targeted segments",
          note: "Rules by country, plan, or attribute.",
          traits: ["Beta cohorts", "Rule evaluation in SDK"],
          model: { n: 5 }
        }
      ],
      states: [
        {
          name: "Serving",
          level: "ok",
          note: "214 flags, 38 of them stale.",
          values: [42000, 38]
        },
        {
          name: "Rollout in progress",
          level: "busy",
          note: "new-checkout at 25% of users.",
          values: [44000, 38]
        },
        {
          name: "Stale SDK caches",
          level: "warn",
          note: "Streaming dropped; 1,200 SDKs on cached rules.",
          values: [41000, 38]
        },
        {
          name: "Evaluation outage",
          level: "crit",
          note: "SDKs falling back to coded defaults.",
          values: [0, 38]
        }
      ],
      indicators: [
        { name: "Evaluations per second", unit: "", max: 100000 },
        { name: "Stale flags", unit: "", max: 200 }
      ],
      actions: [
        {
          name: "Toggle flag",
          note: "Flips a flag for its targets.",
          fx: "shuffle"
        },
        {
          name: "Ramp rollout",
          note: "Raises the exposure percentage.",
          fx: "flush"
        },
        {
          name: "Kill switch",
          note: "Turns a feature off everywhere.",
          fx: "block"
        }
      ],
      inputs: [
        {
          name: "Evaluation request",
          note: "Flag key plus user context.",
          via: ["https", "grpc"]
        }
      ],
      outputs: [
        {
          name: "Flag stream",
          note: "Rule changes pushed to SDKs.",
          via: ["sse"]
        },
        {
          name: "Exposure event",
          note: "Which variant each user saw.",
          via: ["https"]
        }
      ]
    },
  
    // Security & Identity
    {
      id: "identity-provider",
      name: "Identity Provider",
      cat: "security",
      summary: "Authenticates users and issues tokens that other services trust.",
      model: { kind: "vault", mark: "tri" },
      types: [
        {
          name: "OIDC provider",
          note: "Issues ID and access tokens via OAuth flows.",
          traits: ["Authorization code + PKCE", "Published JWKS"]
        },
        {
          name: "SAML IdP",
          note: "Signs XML assertions for enterprise apps.",
          traits: ["Metadata exchange", "IdP- or SP-initiated"],
          model: { mark: "diamond" }
        },
        {
          name: "Workforce SSO with MFA",
          note: "Single sign-on with second factors.",
          traits: ["Passkeys and TOTP", "Conditional access"],
          model: { mark: "key" }
        }
      ],
      states: [
        {
          name: "Authenticating",
          level: "ok",
          note: "5,400 sign-ins per minute.",
          values: [5400, 18]
        },
        {
          name: "Login surge",
          level: "busy",
          note: "Start-of-day peak in APAC.",
          values: [17200, 21]
        },
        {
          name: "Credential stuffing",
          level: "warn",
          note: "Step-up MFA forced for risky sign-ins.",
          values: [19400, 62]
        },
        {
          name: "Signing key compromised",
          level: "crit",
          note: "All tokens revoked; key rotation in progress.",
          values: [0, 100]
        }
      ],
      indicators: [
        { name: "Sign-ins per minute", unit: "", max: 20000 },
        { name: "MFA challenge rate", unit: "%", max: 100 }
      ],
      actions: [
        {
          name: "Rotate signing keys",
          note: "Publishes a new key and retires the old one.",
          fx: "spin"
        },
        {
          name: "Revoke sessions",
          note: "Ends every session for a user.",
          fx: "evict"
        },
        { name: "Require step-up", note: "Demands a second factor.", fx: "block" }
      ],
      inputs: [
        {
          name: "Auth request",
          note: "Redirect from an app with client ID and scopes.",
          via: ["oidc", "saml", "oauth2"]
        }
      ],
      outputs: [
        {
          name: "Tokens",
          note: "Signed ID and access tokens.",
          via: ["oidc", "oauth2"]
        },
        {
          name: "SAML assertion",
          note: "Posted to the service provider.",
          via: ["saml"]
        },
        {
          name: "Audit event",
          note: "Sign-in success or failure.",
          via: ["syslog"]
        }
      ]
    },
    {
      id: "secrets-manager",
      name: "Secrets Manager",
      cat: "security",
      summary:
        "Stores credentials and keys encrypted, with access policies and rotation.",
      model: { kind: "vault" },
      types: [
        {
          name: "Static secrets",
          note: "Versioned values read by applications.",
          traits: ["Scheduled rotation", "Version pinning"]
        },
        {
          name: "Dynamic credentials",
          note: "Generates short-lived credentials on request.",
          traits: ["Unique per client", "Auto-revoked at expiry"],
          model: { mark: "bolt" }
        },
        {
          name: "Key management",
          note: "Envelope encryption with keys that never leave.",
          traits: ["HSM-backed keys", "Encrypt and decrypt APIs"],
          model: { mark: "key" }
        }
      ],
      states: [
        {
          name: "Unsealed",
          level: "ok",
          note: "6,200 active leases.",
          values: [6200, 42]
        },
        {
          name: "Rotating",
          level: "busy",
          note: "Rotating database credentials for 31 services.",
          values: [6400, 42]
        },
        {
          name: "Rotation overdue",
          level: "warn",
          note: "Stripe API key is 214 days old.",
          values: [6100, 214]
        },
        {
          name: "Sealed",
          level: "crit",
          note: "Restarted sealed; waiting for 3 of 5 key shares.",
          values: [0, 214]
        }
      ],
      indicators: [
        { name: "Active leases", unit: "", max: 20000 },
        { name: "Oldest secret", unit: "days", max: 365 }
      ],
      actions: [
        {
          name: "Rotate secret",
          note: "Creates a new version and updates the target.",
          fx: "spin"
        },
        {
          name: "Revoke lease",
          note: "Invalidates issued credentials.",
          fx: "evict"
        },
        { name: "Seal", note: "Locks the store during an incident.", fx: "block" }
      ],
      inputs: [
        {
          name: "Secret request",
          note: "Authenticated by workload identity.",
          via: ["https", "mtls"]
        }
      ],
      outputs: [
        {
          name: "Secret or credential",
          note: "Value with lease duration.",
          via: ["https"]
        },
        {
          name: "Audit log",
          note: "Every read and write, hashed.",
          via: ["syslog"]
        }
      ]
    },
    {
      id: "certificate-authority",
      name: "Certificate Authority",
      cat: "security",
      summary:
        "Issues and revokes the certificates that TLS connections depend on.",
      model: { kind: "vault", mark: "star" },
      types: [
        {
          name: "Public ACME CA",
          note: "Domain-validated certificates on demand.",
          traits: ["90-day certificates", "HTTP-01 and DNS-01 challenges"]
        },
        {
          name: "Private PKI",
          note: "Internal root with intermediates.",
          traits: ["Custom lifetimes", "Root kept offline"],
          model: { mark: "hex" }
        },
        {
          name: "Workload identity",
          note: "Short-lived SVIDs per workload.",
          traits: ["1-hour certificates", "Attested identities"],
          model: { mark: "ring" }
        }
      ],
      states: [
        {
          name: "Issuing",
          level: "ok",
          note: "8,100 certificates per hour.",
          values: [8100, 24]
        },
        {
          name: "Mass rotation",
          level: "busy",
          note: "Reissuing after an intermediate rollover.",
          values: [42000, 24]
        },
        {
          name: "Expiry backlog",
          level: "warn",
          note: "1,460 certificates expire within 7 days.",
          values: [6900, 1460]
        },
        {
          name: "Intermediate revoked",
          level: "crit",
          note: "Chain invalid; clients failing handshakes.",
          values: [0, 1900]
        }
      ],
      indicators: [
        { name: "Issued per hour", unit: "", max: 50000 },
        { name: "Expiring in 7 days", unit: "", max: 2000 }
      ],
      actions: [
        {
          name: "Issue certificate",
          note: "Signs a validated CSR.",
          fx: "flush"
        },
        {
          name: "Revoke",
          note: "Adds a serial to the revocation list.",
          fx: "block"
        },
        {
          name: "Rotate intermediate",
          note: "Switches signing to a new intermediate.",
          fx: "spin"
        }
      ],
      inputs: [
        {
          name: "Certificate request",
          note: "CSR plus proof of control.",
          via: ["acme", "https"]
        }
      ],
      outputs: [
        {
          name: "Signed certificate",
          note: "Leaf plus chain.",
          via: ["acme", "https"]
        },
        {
          name: "Revocation status",
          note: "CRL and OCSP responses.",
          via: ["https"]
        }
      ]
    },
  
    // Observability
    {
      id: "log-aggregator",
      name: "Log Aggregator",
      cat: "observability",
      summary: "Collects, indexes, and searches log lines from every service.",
      model: { kind: "screen", style: "lines" },
      types: [
        {
          name: "Full-text indexed",
          note: "Every field indexed for search.",
          traits: ["Fast arbitrary search", "High storage cost"]
        },
        {
          name: "Label-indexed",
          note: "Only labels indexed; content scanned at query time.",
          traits: ["Cheap ingest", "Slower content search"],
          model: { style: "waterfall" }
        },
        {
          name: "Columnar logs",
          note: "Structured logs in a columnar store.",
          traits: ["SQL analytics", "Strong compression"],
          model: { style: "bars" }
        }
      ],
      states: [
        {
          name: "Ingesting",
          level: "ok",
          note: "620 GB/h from 2,400 hosts.",
          values: [620, 4]
        },
        {
          name: "Ingest burst",
          level: "busy",
          note: "Debug logging enabled on payments.",
          values: [1460, 22]
        },
        {
          name: "Dropping logs",
          level: "warn",
          note: "Daily quota exceeded; sampling at 30%.",
          values: [1980, 180]
        },
        {
          name: "Indexer down",
          level: "crit",
          note: "Buffers filling on every agent.",
          values: [0, 300]
        }
      ],
      indicators: [
        { name: "Ingest volume", unit: "GB/h", max: 2000 },
        { name: "Ingest lag", unit: "s", max: 300 }
      ],
      actions: [
        { name: "Run query", note: "Searches a time range.", fx: "scan" },
        {
          name: "Apply parse rule",
          note: "Extracts fields from raw lines.",
          fx: "flush"
        },
        {
          name: "Apply retention",
          note: "Deletes data past its retention period.",
          fx: "evict"
        }
      ],
      inputs: [
        {
          name: "Log lines",
          note: "From agents and collectors.",
          via: ["otlp", "syslog", "https"]
        }
      ],
      outputs: [
        {
          name: "Query results",
          note: "Matching lines and aggregates.",
          via: ["https"]
        },
        { name: "Archive", note: "Compressed chunks.", via: ["s3"] }
      ]
    },
    {
      id: "metrics-store",
      name: "Metrics Store",
      cat: "observability",
      summary:
        "Long-term, multi-tenant backend that evaluates metric queries and recording rules.",
      model: { kind: "screen", style: "bars" },
      types: [
        {
          name: "Long-term storage",
          note: "Horizontally scaled blocks in object storage.",
          traits: ["Years of retention", "Per-tenant limits"]
        },
        {
          name: "Recording rules engine",
          note: "Precomputes expensive queries on a schedule.",
          traits: ["Fast dashboards", "Rules to maintain"],
          model: { style: "curve" }
        },
        {
          name: "Federated query",
          note: "Queries many sources through one endpoint.",
          traits: ["Global view", "Partial results on failure"],
          model: { style: "grid" }
        }
      ],
      states: [
        {
          name: "Healthy",
          level: "ok",
          note: "6.4 M active series across 22 tenants.",
          values: [6400000, 1.4]
        },
        {
          name: "Compacting",
          level: "busy",
          note: "Merging 2 h blocks into 24 h blocks.",
          values: [6400000, 3.2]
        },
        {
          name: "Slow queries",
          level: "warn",
          note: "A dashboard querying 90 days at 15 s steps.",
          values: [6500000, 18]
        },
        {
          name: "Ingester ring unhealthy",
          level: "crit",
          note: "Half the ingesters out of the ring; writes rejected.",
          values: [3100000, 29]
        }
      ],
      indicators: [
        { name: "Active series", unit: "", max: 20000000 },
        { name: "Query latency p95", unit: "s", max: 30 }
      ],
      actions: [
        {
          name: "Evaluate rules",
          note: "Runs recording and alerting rules.",
          fx: "flush"
        },
        {
          name: "Compact blocks",
          note: "Merges and deduplicates blocks.",
          fx: "compress"
        },
        {
          name: "Query range",
          note: "Runs a query over a time window.",
          fx: "scan"
        }
      ],
      inputs: [
        {
          name: "Remote write",
          note: "Batched samples from agents.",
          via: ["promrw", "otlp"]
        }
      ],
      outputs: [
        {
          name: "Query result",
          note: "Matrix or vector responses.",
          via: ["https"]
        },
        {
          name: "Rule result",
          note: "Firing alerts sent onward.",
          via: ["https"]
        }
      ]
    },
    {
      id: "trace-collector",
      name: "Trace Collector",
      cat: "observability",
      summary: "Receives spans, samples them, and exports traces to storage.",
      model: { kind: "screen", style: "waterfall" },
      types: [
        {
          name: "Head-sampled",
          note: "Keep-or-drop decided when the trace starts.",
          traits: ["Cheap", "Misses rare errors"]
        },
        {
          name: "Tail-sampled",
          note: "Decides after the whole trace arrives.",
          traits: ["Keeps all errors and slow traces", "Buffers spans in memory"],
          model: { style: "lines" }
        },
        {
          name: "LLM tracing",
          note: "Spans carry prompts, token counts, and cost.",
          traits: ["Token and cost attributes", "Prompt redaction"],
          model: { style: "curve" }
        }
      ],
      states: [
        {
          name: "Collecting",
          level: "ok",
          note: "120,000 spans/s at a 10% head sample.",
          values: [120000, 10]
        },
        {
          name: "Buffering",
          level: "busy",
          note: "Holding 30 s of spans for tail decisions.",
          values: [210000, 10]
        },
        {
          name: "Exporter backpressure",
          level: "warn",
          note: "Backend slow; sampling cut to 2%.",
          values: [340000, 2]
        },
        {
          name: "Exporter down",
          level: "crit",
          note: "Queue full; spans dropped.",
          values: [0, 0]
        }
      ],
      indicators: [
        { name: "Spans per second", unit: "", max: 500000 },
        { name: "Sampling rate", unit: "%", max: 100 }
      ],
      actions: [
        {
          name: "Adjust sampling",
          note: "Changes the sampling policy.",
          fx: "compress"
        },
        { name: "Flush batch", note: "Exports buffered spans now.", fx: "flush" },
        {
          name: "Inspect trace",
          note: "Follows one trace across services.",
          fx: "scan"
        }
      ],
      inputs: [{ name: "Spans", note: "From SDKs and agents.", via: ["otlp"] }],
      outputs: [
        { name: "Sampled traces", note: "To the trace backend.", via: ["otlp"] },
        {
          name: "Span metrics",
          note: "RED metrics derived from spans.",
          via: ["promrw"]
        }
      ]
    },
    {
      id: "alert-manager",
      name: "Alert Manager",
      cat: "observability",
      summary: "Groups, deduplicates, and routes alerts to the people on call.",
      model: { kind: "beacon", top: "siren" },
      types: [
        {
          name: "Threshold alerts",
          note: "Fires when a metric crosses a value.",
          traits: ["Simple to write", "Noisy near thresholds"]
        },
        {
          name: "SLO burn-rate alerts",
          note: "Fires when error budget burns too fast.",
          traits: ["Multi-window checks", "Pages on user impact"],
          model: { top: "dish" }
        },
        {
          name: "Anomaly detection",
          note: "Fires on deviation from a learned baseline.",
          traits: ["Seasonality aware", "Needs training history"],
          model: { top: "mast" }
        }
      ],
      states: [
        {
          name: "Quiet",
          level: "ok",
          note: "2 low-priority alerts firing.",
          values: [2, 0]
        },
        {
          name: "Grouping burst",
          level: "busy",
          note: "Folding 38 alerts into 3 notifications.",
          values: [38, 3]
        },
        {
          name: "Paging",
          level: "warn",
          note: "SEV-2 on checkout; primary on-call paged.",
          values: [61, 14]
        },
        {
          name: "Route broken",
          level: "crit",
          note: "Pager integration token expired; pages not sent.",
          values: [140, 0]
        }
      ],
      indicators: [
        { name: "Firing alerts", unit: "", max: 200 },
        { name: "Pages per hour", unit: "", max: 50 }
      ],
      actions: [
        {
          name: "Silence",
          note: "Mutes matching alerts for a window.",
          fx: "block"
        },
        { name: "Escalate", note: "Pages the next tier.", fx: "broadcast" },
        { name: "Acknowledge", note: "Stops repeat notifications.", fx: "pulse" }
      ],
      inputs: [
        {
          name: "Alert",
          note: "Labels, annotations, and start time.",
          via: ["https"]
        }
      ],
      outputs: [
        {
          name: "Page",
          note: "Phone, SMS, or app push to on-call.",
          via: ["https", "smtp"]
        },
        {
          name: "Chat message",
          note: "Posted to the incident channel.",
          via: ["https"]
        }
      ]
    },
  
    // External
    {
      id: "third-party-api",
      name: "Third-Party API",
      cat: "external",
      summary: "Service outside your control, such as payments, maps, or tax.",
      model: { kind: "monolith" },
      types: [
        {
          name: "Synchronous REST",
          note: "Request and response within the call.",
          traits: ["Simple integration", "Their latency becomes yours"]
        },
        {
          name: "Async with callbacks",
          note: "Accepts work and reports results by webhook.",
          traits: ["Long-running jobs", "Reconcile missed callbacks"]
        },
        {
          name: "Batch file exchange",
          note: "Files exchanged on a schedule.",
          traits: ["Bulk volumes", "Hours of delay"]
        }
      ],
      states: [
        {
          name: "Operational",
          level: "ok",
          note: "Status page green.",
          values: [99.9, 280]
        },
        {
          name: "Near quota",
          level: "busy",
          note: "At 87% of 10,000 requests per minute.",
          values: [99.7, 340]
        },
        {
          name: "Degraded",
          level: "warn",
          note: "Provider reports elevated latency in EU.",
          values: [94.1, 1900]
        },
        {
          name: "Outage",
          level: "crit",
          note: "Returning 503; failing over to backup provider.",
          values: [12, 3000]
        }
      ],
      indicators: [
        { name: "Success rate", unit: "%", max: 100 },
        { name: "Latency p95", unit: "ms", max: 3000 }
      ],
      actions: [
        {
          name: "Retry with backoff",
          note: "Retries with jitter and an idempotency key.",
          fx: "pulse"
        },
        {
          name: "Fail over provider",
          note: "Routes to the secondary vendor.",
          fx: "shuffle"
        },
        {
          name: "Reconcile",
          note: "Compares your records with theirs.",
          fx: "scan"
        }
      ],
      inputs: [
        { name: "Response", note: "Result of your call.", via: ["https"] },
        {
          name: "Callback",
          note: "Asynchronous result notification.",
          via: ["https"]
        }
      ],
      outputs: [
        {
          name: "API call",
          note: "Authenticated with an OAuth client or API key.",
          via: ["https", "oauth2"]
        }
      ]
    },
    // AI Inference & Agents
    {
      id: "llm-inference-server",
      name: "LLM Inference Server",
      cat: "ai",
      summary:
        "GPU server that turns prompts into streamed tokens from a large language model.",
      model: { kind: "chip", fins: 6 },
      types: [
        {
          name: "Continuous batching",
          note: "New requests join the running batch every step.",
          traits: ["High GPU utilization", "Paged KV cache"]
        },
        {
          name: "Speculative decoding",
          note: "A draft model proposes tokens that the target model verifies.",
          traits: ["Lower latency per token", "Extra memory for the draft"],
          model: { fins: 8 }
        },
        {
          name: "Quantized serving",
          note: "Weights in FP8 or INT4.",
          traits: ["Fits on fewer GPUs", "Small quality loss"],
          model: { fins: 4 }
        }
      ],
      states: [
        {
          name: "Serving",
          level: "ok",
          note: "8×H100 replica, 64 sequences in batch.",
          values: [180, 3100, 62]
        },
        {
          name: "Prefill burst",
          level: "busy",
          note: "Long-context prompts arriving together.",
          values: [690, 2400, 81]
        },
        {
          name: "KV cache pressure",
          level: "warn",
          note: "Preempting 14 sequences and recomputing prefixes.",
          values: [1400, 1700, 98]
        },
        {
          name: "GPU fault",
          level: "crit",
          note: "GPU 3 dropped off the bus; replica out of the pool.",
          values: [2000, 0, 0]
        }
      ],
      indicators: [
        { name: "Time to first token", unit: "ms", max: 2000 },
        { name: "Output tokens per second", unit: "", max: 5000 },
        { name: "KV cache used", unit: "%", max: 100 }
      ],
      actions: [
        { name: "Load adapter", note: "Hot-swaps a LoRA adapter.", fx: "flush" },
        { name: "Scale replicas", note: "Adds model replicas.", fx: "scale" },
        { name: "Evict KV cache", note: "Frees cached prefixes.", fx: "evict" }
      ],
      inputs: [
        {
          name: "Prompt",
          note: "Messages, sampling settings, and tools.",
          via: ["openai", "grpc"]
        }
      ],
      outputs: [
        {
          name: "Token stream",
          note: "Tokens as they are generated.",
          via: ["sse", "grpc"]
        },
        {
          name: "Usage record",
          note: "Input and output token counts.",
          via: ["otlp"]
        }
      ]
    },
    {
      id: "model-server",
      name: "Model Server",
      cat: "ai",
      summary:
        "Serves predictions from classical ML models, such as scores and classes.",
      model: { kind: "chip", mark: "tri" },
      types: [
        {
          name: "Online inference",
          note: "One prediction per request.",
          traits: ["Millisecond latency", "Dynamic batching"]
        },
        {
          name: "Batch inference",
          note: "Scores whole tables on a schedule.",
          traits: ["Cheap per prediction", "Results hours old"],
          model: { mark: "bars" }
        },
        {
          name: "Edge inference",
          note: "Compiled model running on device.",
          traits: ["Works offline", "Size-constrained models"],
          model: { mark: "dot" }
        }
      ],
      states: [
        {
          name: "Serving",
          level: "ok",
          note: "churn-model v14 on 4 replicas.",
          values: [6400, 24]
        },
        {
          name: "Warming up",
          level: "busy",
          note: "Loading v15 weights and compiling graphs.",
          values: [800, 140]
        },
        {
          name: "Feature skew",
          level: "warn",
          note: "3 of 41 serving features differ from training.",
          values: [6100, 26]
        },
        {
          name: "Load failed",
          level: "crit",
          note: "Artifact checksum mismatch; serving v13.",
          values: [0, 200]
        }
      ],
      indicators: [
        { name: "Predictions per second", unit: "", max: 20000 },
        { name: "Latency p99", unit: "ms", max: 200 }
      ],
      actions: [
        {
          name: "Swap version",
          note: "Routes traffic to a new model version.",
          fx: "shuffle"
        },
        {
          name: "Shadow test",
          note: "Mirrors traffic to a candidate model.",
          fx: "replicate"
        },
        { name: "Scale replicas", note: "Adds serving replicas.", fx: "scale" }
      ],
      inputs: [
        {
          name: "Feature vector",
          note: "Named features for one entity.",
          via: ["grpc", "https"]
        }
      ],
      outputs: [
        {
          name: "Prediction",
          note: "Score, class, and model version.",
          via: ["grpc", "https"]
        },
        {
          name: "Prediction log",
          note: "Inputs and outputs for monitoring.",
          via: ["kafka"]
        }
      ]
    },
    {
      id: "embedding-service",
      name: "Embedding Service",
      cat: "ai",
      summary: "Converts text or images into vectors that capture their meaning.",
      model: { kind: "chip", mark: "hex" },
      types: [
        {
          name: "Text embeddings",
          note: "Dense vectors for passages and queries.",
          traits: ["1,024 dimensions", "Matryoshka truncation"]
        },
        {
          name: "Multimodal embeddings",
          note: "Images and text in one vector space.",
          traits: ["Cross-modal search", "Larger model"],
          model: { mark: "diamond" }
        },
        {
          name: "Sparse embeddings",
          note: "Learned term weights for lexical match.",
          traits: ["Inverted-index friendly", "Interpretable terms"],
          model: { mark: "bars" }
        }
      ],
      states: [
        {
          name: "Serving",
          level: "ok",
          note: "Batches filling to 72% on average.",
          values: [18400, 72]
        },
        {
          name: "Backfill",
          level: "busy",
          note: "Re-embedding 40 M support articles.",
          values: [44100, 98]
        },
        {
          name: "Version mismatch",
          level: "warn",
          note: "Index built with v2; queries embedded with v3.",
          values: [18000, 70]
        },
        {
          name: "Out of memory",
          level: "crit",
          note: "Batch of 512 long documents crashed the worker.",
          values: [0, 0]
        }
      ],
      indicators: [
        { name: "Embeddings per second", unit: "", max: 50000 },
        { name: "Batch fill", unit: "%", max: 100 }
      ],
      actions: [
        {
          name: "Re-embed corpus",
          note: "Regenerates every stored vector.",
          fx: "flush"
        },
        {
          name: "Batch requests",
          note: "Groups small requests for throughput.",
          fx: "compress"
        },
        {
          name: "Swap model",
          note: "Moves to a new embedding model.",
          fx: "shuffle"
        }
      ],
      inputs: [
        {
          name: "Text or image",
          note: "Up to 8,192 tokens per item.",
          via: ["openai", "grpc"]
        }
      ],
      outputs: [
        {
          name: "Vector",
          note: "Normalized float32 array.",
          via: ["grpc", "https"]
        }
      ]
    },
    {
      id: "ai-gateway",
      name: "AI Gateway",
      cat: "ai",
      summary:
        "Routes model requests across providers with token budgets and fallbacks.",
      model: { kind: "gate", n: 0, w: 2.4, mark: "star" },
      types: [
        {
          name: "Multi-provider router",
          note: "One API in front of several model vendors.",
          traits: ["Automatic fallback", "Unified keys"]
        },
        {
          name: "Cost-aware router",
          note: "Sends easy requests to cheaper models.",
          traits: ["Classifier picks the model", "Budget per team"],
          model: { mark: "bars" }
        },
        {
          name: "Self-hosted proxy",
          note: "Fronts in-house model servers.",
          traits: ["Data stays in network", "Per-model quotas"],
          model: { mark: "hex" }
        }
      ],
      states: [
        {
          name: "Routing",
          level: "ok",
          note: "1.84 M tokens per minute across 3 providers.",
          values: [1840000, 1.2]
        },
        {
          name: "Budget throttling",
          level: "busy",
          note: "Team research at its daily token budget.",
          values: [920000, 2.4]
        },
        {
          name: "Provider degraded",
          level: "warn",
          note: "Primary returning 529 Overloaded; routing to secondary.",
          values: [1610000, 18]
        },
        {
          name: "All providers failing",
          level: "crit",
          note: "Every upstream timing out.",
          values: [0, 30]
        }
      ],
      indicators: [
        { name: "Tokens per minute", unit: "", max: 5000000 },
        { name: "Fallback rate", unit: "%", max: 30 }
      ],
      actions: [
        {
          name: "Fail over provider",
          note: "Moves traffic to the next provider.",
          fx: "shuffle"
        },
        {
          name: "Enforce token budget",
          note: "Rejects requests over budget.",
          fx: "block"
        },
        {
          name: "Route by cost",
          note: "Re-evaluates routing weights.",
          fx: "flush"
        }
      ],
      inputs: [
        {
          name: "Model request",
          note: "Prompt with team and model hints.",
          via: ["openai", "https"]
        }
      ],
      outputs: [
        {
          name: "Provider request",
          note: "Translated to the provider format.",
          via: ["openai", "https"]
        },
        {
          name: "Usage and cost",
          note: "Tokens and price per request.",
          via: ["kafka", "otlp"]
        }
      ]
    },
    {
      id: "semantic-cache",
      name: "Semantic Cache",
      cat: "ai",
      summary:
        "Returns stored model answers for prompts that mean the same thing.",
      model: { kind: "tray", n: 3, mark: "ring" },
      types: [
        {
          name: "Exact + semantic",
          note: "Exact match first, then embedding similarity.",
          traits: ["Cheap exact hits", "Threshold tuning"]
        },
        {
          name: "Semantic only",
          note: "Every lookup is a vector search.",
          traits: ["Catches paraphrases", "Risk of near-miss answers"],
          model: { n: 2 }
        },
        {
          name: "Prompt-prefix cache",
          note: "Reuses computed KV state for shared prefixes.",
          traits: ["Speeds up long system prompts", "Lives on the GPU"],
          model: { n: 4, mark: "bolt" }
        }
      ],
      states: [
        {
          name: "Serving",
          level: "ok",
          note: "Similarity threshold 0.92.",
          values: [31, 1240]
        },
        {
          name: "Warming",
          level: "busy",
          note: "Seeding from yesterday’s logs.",
          values: [8, 210]
        },
        {
          name: "Stale answers",
          level: "warn",
          note: "Hits served for questions whose source docs changed.",
          values: [34, 1300]
        },
        {
          name: "Embedder mismatch",
          level: "crit",
          note: "Lookups use a different embedding model; hit rate zero.",
          values: [0, 0]
        }
      ],
      indicators: [
        { name: "Hit rate", unit: "%", max: 100 },
        { name: "Cost saved per day", unit: "USD", max: 5000 }
      ],
      actions: [
        {
          name: "Invalidate by source",
          note: "Drops answers tied to an updated document.",
          fx: "evict"
        },
        {
          name: "Raise threshold",
          note: "Requires closer matches.",
          fx: "compress"
        },
        {
          name: "Warm from logs",
          note: "Stores answers to frequent questions.",
          fx: "flush"
        }
      ],
      inputs: [
        {
          name: "Prompt lookup",
          note: "Prompt text and its embedding.",
          via: ["grpc", "https"]
        }
      ],
      outputs: [
        {
          name: "Cached completion",
          note: "Stored answer with similarity score.",
          via: ["https"]
        },
        { name: "Miss forwarded", note: "Sent on to the model.", via: ["openai"] }
      ]
    },
    {
      id: "guardrails",
      name: "Guardrails",
      cat: "ai",
      summary:
        "Screens model inputs and outputs for policy violations, PII, and injection.",
      model: { kind: "gate", n: 3 },
      types: [
        {
          name: "Input filter",
          note: "Checks prompts before the model sees them.",
          traits: ["Prompt-injection detection", "Topic restrictions"]
        },
        {
          name: "Output filter",
          note: "Checks completions before the user sees them.",
          traits: ["PII redaction", "Groundedness check"],
          model: { n: 5 }
        },
        {
          name: "Tool-call policy",
          note: "Approves or blocks agent actions.",
          traits: ["Allowlisted tools", "Human approval for risky calls"],
          model: { n: 2, mark: "check" }
        }
      ],
      states: [
        {
          name: "Screening",
          level: "ok",
          note: "1.4% of requests flagged.",
          values: [1.4, 38]
        },
        {
          name: "Policy rollout",
          level: "busy",
          note: "Policy v9 reaching all regions.",
          values: [1.6, 44]
        },
        {
          name: "Injection attempts",
          level: "warn",
          note: "Attempts embedded in uploaded PDFs rising.",
          values: [7.8, 52]
        },
        {
          name: "Classifier unavailable",
          level: "crit",
          note: "Failing closed; requests blocked.",
          values: [20, 400]
        }
      ],
      indicators: [
        { name: "Flagged", unit: "%", max: 20 },
        { name: "Added latency p95", unit: "ms", max: 400 }
      ],
      actions: [
        {
          name: "Block request",
          note: "Rejects with a policy reason.",
          fx: "block"
        },
        {
          name: "Redact PII",
          note: "Masks emails, phones, and card numbers.",
          fx: "scan"
        },
        {
          name: "Update policy",
          note: "Deploys new rules and classifier thresholds.",
          fx: "flush"
        }
      ],
      inputs: [
        {
          name: "Prompt or completion",
          note: "Text plus conversation context.",
          via: ["grpc", "https"]
        }
      ],
      outputs: [
        {
          name: "Verdict",
          note: "Allow, block, or redact with reasons.",
          via: ["grpc"]
        },
        {
          name: "Redacted text",
          note: "Text with spans masked.",
          via: ["grpc", "https"]
        },
        { name: "Safety event", note: "Flag record for review.", via: ["kafka"] }
      ]
    },
    {
      id: "document-ingestion",
      name: "Document Ingestion Pipeline",
      cat: "ai",
      summary: "Parses, chunks, and enriches documents so they can be retrieved.",
      model: { kind: "pipeline", n: 4 },
      types: [
        {
          name: "File parsing",
          note: "Extracts text, tables, and layout from PDFs and Office files.",
          traits: ["OCR for scans", "Table structure kept"]
        },
        {
          name: "Web crawl",
          note: "Fetches and cleans pages from sites.",
          traits: ["Respects robots.txt", "Boilerplate removal"],
          model: { n: 3 }
        },
        {
          name: "Connector sync",
          note: "Pulls from SaaS tools with their permissions.",
          traits: ["Incremental sync", "Per-document ACLs"],
          model: { n: 4, flow: true }
        }
      ],
      states: [
        {
          name: "Ingesting",
          level: "ok",
          note: "Chunking at 512 tokens with 64 overlap.",
          values: [42000, 0.8]
        },
        {
          name: "Full re-sync",
          level: "busy",
          note: "Re-reading the whole wiki after a schema change.",
          values: [168000, 1.1]
        },
        {
          name: "OCR backlog",
          level: "warn",
          note: "9,800 scanned contracts waiting.",
          values: [9800, 4.2]
        },
        {
          name: "Source auth expired",
          level: "crit",
          note: "Drive connector token revoked.",
          values: [0, 10]
        }
      ],
      indicators: [
        { name: "Documents per hour", unit: "", max: 200000 },
        { name: "Parse failures", unit: "%", max: 10 }
      ],
      actions: [
        {
          name: "Re-chunk",
          note: "Splits again with new size settings.",
          fx: "shuffle"
        },
        {
          name: "Extract",
          note: "Pulls text and metadata from a file.",
          fx: "scan"
        },
        { name: "Sync now", note: "Fetches changes from sources.", fx: "flush" }
      ],
      inputs: [
        {
          name: "Source document",
          note: "Files, pages, and records.",
          via: ["https", "s3", "sftp"]
        }
      ],
      outputs: [
        {
          name: "Chunks and metadata",
          note: "Text spans with source and ACLs.",
          via: ["kafka", "grpc"]
        },
        {
          name: "Embedding request",
          note: "Chunks sent for vectors.",
          via: ["grpc"]
        }
      ]
    },
    {
      id: "retriever",
      name: "Retriever",
      cat: "ai",
      summary:
        "Finds candidate passages relevant to a query for a model to read.",
      model: { kind: "cards", n: 6, fan: true },
      types: [
        {
          name: "Dense retrieval",
          note: "Vector search over passage embeddings.",
          traits: ["Matches meaning", "Weak on exact identifiers"]
        },
        {
          name: "Hybrid retrieval",
          note: "Combines keyword and vector results.",
          traits: ["Catches exact terms", "Two indexes to keep fresh"],
          model: { n: 4 }
        },
        {
          name: "Multi-query",
          note: "Rewrites the query several ways and merges.",
          traits: ["Higher recall", "Extra model calls"],
          model: { n: 7 }
        }
      ],
      states: [
        {
          name: "Retrieving",
          level: "ok",
          note: "Top 20 candidates in 62 ms.",
          values: [91, 62]
        },
        {
          name: "Index refreshing",
          level: "busy",
          note: "Merging today’s chunks.",
          values: [89, 110]
        },
        {
          name: "Low recall",
          level: "warn",
          note: "New product docs not yet chunked.",
          values: [71, 58]
        },
        {
          name: "Index unreachable",
          level: "crit",
          note: "Answers generated without context.",
          values: [0, 500]
        }
      ],
      indicators: [
        { name: "Recall@20", unit: "%", max: 100 },
        { name: "Latency p95", unit: "ms", max: 500 }
      ],
      actions: [
        {
          name: "Rewrite query",
          note: "Expands acronyms and splits questions.",
          fx: "shuffle"
        },
        {
          name: "Widen search",
          note: "Raises k for broad questions.",
          fx: "scale"
        },
        {
          name: "Filter by access",
          note: "Drops passages the user cannot see.",
          fx: "block"
        }
      ],
      inputs: [
        {
          name: "Query",
          note: "User question and filters.",
          via: ["grpc", "https"]
        }
      ],
      outputs: [
        {
          name: "Candidate passages",
          note: "Text with source links and scores.",
          via: ["grpc"]
        },
        {
          name: "Vector query",
          note: "Sent to the vector database.",
          via: ["grpc"]
        }
      ]
    },
    {
      id: "reranker",
      name: "Reranker",
      cat: "ai",
      summary:
        "Reorders candidate passages by how well each one answers the query.",
      model: { kind: "columns", n: 6, sorted: true },
      types: [
        {
          name: "Cross-encoder",
          note: "Scores each query-passage pair jointly.",
          traits: ["High precision", "Cost grows with candidates"]
        },
        {
          name: "LLM as reranker",
          note: "A language model ranks the list.",
          traits: ["Follows instructions", "Slow and costly"],
          model: { n: 5 }
        },
        {
          name: "Late interaction",
          note: "Token-level vectors matched at query time.",
          traits: ["Fast scoring", "Large index"],
          model: { n: 7 }
        }
      ],
      states: [
        {
          name: "Ranking",
          level: "ok",
          note: "Reranking 50 candidates to the top 8.",
          values: [0.71, 84]
        },
        {
          name: "Large candidate set",
          level: "busy",
          note: "Multi-query sent 200 candidates.",
          values: [0.72, 260]
        },
        {
          name: "Truncating",
          level: "warn",
          note: "Passages over 512 tokens cut off.",
          values: [0.61, 88]
        },
        {
          name: "Unavailable",
          level: "crit",
          note: "Passing through retriever order.",
          values: [0.43, 0]
        }
      ],
      indicators: [
        { name: "nDCG@10", unit: "", max: 1 },
        { name: "Latency p95", unit: "ms", max: 400 }
      ],
      actions: [
        {
          name: "Rerank",
          note: "Scores and sorts the candidates.",
          fx: "shuffle"
        },
        {
          name: "Trim to top k",
          note: "Keeps the best passages for the context window.",
          fx: "compress"
        },
        {
          name: "Score pair",
          note: "Explains one query-passage score.",
          fx: "scan"
        }
      ],
      inputs: [
        {
          name: "Query and candidates",
          note: "From the retriever.",
          via: ["grpc"]
        }
      ],
      outputs: [
        {
          name: "Ranked passages",
          note: "Ordered with relevance scores.",
          via: ["grpc"]
        }
      ]
    },
    {
      id: "agent-orchestrator",
      name: "Agent Orchestrator",
      cat: "ai",
      summary:
        "Runs the loop of planning, calling tools, and reading results until a task is done.",
      model: { kind: "ring", n: 4, core: true },
      types: [
        {
          name: "Single agent loop",
          note: "One model calls tools until it answers.",
          traits: ["Simple control flow", "Context grows each step"]
        },
        {
          name: "Planner and executor",
          note: "One model plans; another carries out steps.",
          traits: ["Explicit plan", "Replans on failure"],
          model: { n: 5 }
        },
        {
          name: "Multi-agent supervisor",
          note: "A lead agent delegates to specialist agents.",
          traits: ["Parallel subtasks", "Higher token cost"],
          model: { n: 6 }
        }
      ],
      states: [
        {
          name: "Running",
          level: "ok",
          note: "Step 7 of an expense-audit task.",
          values: [7, 92]
        },
        {
          name: "Planning",
          level: "busy",
          note: "Drafting a 5-step plan.",
          values: [2, 92]
        },
        {
          name: "Looping",
          level: "warn",
          note: "Calling search with the same arguments repeatedly.",
          values: [41, 63]
        },
        {
          name: "Budget exhausted",
          level: "crit",
          note: "Stopped at the 200,000-token budget.",
          values: [50, 0]
        }
      ],
      indicators: [
        { name: "Steps this task", unit: "", max: 50 },
        { name: "Task success", unit: "%", max: 100 }
      ],
      actions: [
        { name: "Plan steps", note: "Breaks the task into steps.", fx: "flush" },
        {
          name: "Call tools",
          note: "Runs tool calls in parallel.",
          fx: "broadcast"
        },
        { name: "Hand off to human", note: "Pauses for approval.", fx: "block" }
      ],
      inputs: [
        {
          name: "Task",
          note: "Goal, context, and constraints.",
          via: ["openai", "https"]
        },
        { name: "Tool result", note: "Output from a tool call.", via: ["mcp"] }
      ],
      outputs: [
        { name: "Tool call", note: "Tool name and arguments.", via: ["mcp"] },
        {
          name: "Model call",
          note: "Next step with the transcript.",
          via: ["openai"]
        },
        { name: "Final answer", note: "Streamed to the user.", via: ["sse"] }
      ]
    },
    {
      id: "tool-server",
      name: "Tool Server (MCP)",
      cat: "ai",
      summary:
        "Exposes tools, resources, and prompts to agents over the Model Context Protocol.",
      model: { kind: "rack", n: 3, mark: "plus" },
      types: [
        {
          name: "Local stdio server",
          note: "Runs as a subprocess of the client.",
          traits: ["No network exposure", "One client per process"]
        },
        {
          name: "Remote HTTP server",
          note: "Hosted endpoint with OAuth.",
          traits: ["Shared across users", "Per-user authorization"],
          model: { n: 4 }
        },
        {
          name: "Aggregating proxy",
          note: "One endpoint that fronts many servers.",
          traits: ["Central policy", "Tool namespacing"],
          model: { n: 5 }
        }
      ],
      states: [
        {
          name: "Ready",
          level: "ok",
          note: "14 tools listed.",
          values: [420, 0.4]
        },
        {
          name: "Downstream rate limit",
          level: "busy",
          note: "Backing off from the CRM API.",
          values: [880, 1.2]
        },
        {
          name: "Auth expired",
          level: "warn",
          note: "OAuth refresh failing for 12 users.",
          values: [210, 6.1]
        },
        {
          name: "Disconnected",
          level: "crit",
          note: "Clients cannot open a session.",
          values: [0, 10]
        }
      ],
      indicators: [
        { name: "Tool calls per minute", unit: "", max: 3000 },
        { name: "Error rate", unit: "%", max: 10 }
      ],
      actions: [
        {
          name: "List tools",
          note: "Announces tools and their schemas.",
          fx: "broadcast"
        },
        { name: "Call tool", note: "Runs one tool with arguments.", fx: "pulse" },
        {
          name: "Refresh token",
          note: "Renews downstream credentials.",
          fx: "spin"
        }
      ],
      inputs: [
        {
          name: "JSON-RPC request",
          note: "tools/list, tools/call, resources/read.",
          via: ["mcp"]
        },
        {
          name: "Authorization",
          note: "Access token for the user.",
          via: ["oauth2"]
        }
      ],
      outputs: [
        {
          name: "Tool result",
          note: "Structured content returned to the agent.",
          via: ["mcp"]
        },
        {
          name: "Downstream call",
          note: "Request to the wrapped system.",
          via: ["https"]
        }
      ]
    },
  
    // ML Platform
    {
      id: "feature-store",
      name: "Feature Store",
      cat: "ml",
      summary:
        "Serves the same feature values to training and to live predictions.",
      model: { kind: "crates", n: 4, mark: "bars" },
      types: [
        {
          name: "Online store",
          note: "Low-latency lookups by entity key.",
          traits: ["Millisecond reads", "Latest values only"]
        },
        {
          name: "Offline store",
          note: "Full history for building training sets.",
          traits: ["Point-in-time joins", "Columnar files"],
          model: { n: 6 }
        },
        {
          name: "Streaming features",
          note: "Computed from events as they arrive.",
          traits: ["Seconds-fresh aggregates", "Windowed state"],
          model: { n: 3, mark: "wave" }
        }
      ],
      states: [
        {
          name: "Fresh",
          level: "ok",
          note: "412 features for 9 entity types.",
          values: [6, 3]
        },
        {
          name: "Materializing",
          level: "busy",
          note: "Copying offline values to the online store.",
          values: [9, 18]
        },
        {
          name: "Stale features",
          level: "warn",
          note: "user_7d_spend 74 min behind.",
          values: [7, 74]
        },
        {
          name: "Online store down",
          level: "crit",
          note: "Models falling back to defaults.",
          values: [50, 120]
        }
      ],
      indicators: [
        { name: "Online read p99", unit: "ms", max: 50 },
        { name: "Freshness lag", unit: "min", max: 120 }
      ],
      actions: [
        {
          name: "Materialize",
          note: "Pushes latest values online.",
          fx: "flush"
        },
        {
          name: "Backfill",
          note: "Computes history for a new feature.",
          fx: "replicate"
        },
        {
          name: "Point-in-time join",
          note: "Builds a leak-free training set.",
          fx: "scan"
        }
      ],
      inputs: [
        {
          name: "Feature write",
          note: "From batch and streaming jobs.",
          via: ["kafka", "s3"]
        }
      ],
      outputs: [
        {
          name: "Online features",
          note: "Values for one entity.",
          via: ["grpc", "resp"]
        },
        {
          name: "Training set",
          note: "Features joined to labels.",
          via: ["s3", "flight"]
        }
      ]
    },
    {
      id: "training-cluster",
      name: "Training Cluster",
      cat: "ml",
      summary: "GPU nodes that train or fine-tune models on large datasets.",
      model: { kind: "rack", n: 6, chips: true },
      types: [
        {
          name: "Pretraining",
          note: "Thousands of GPUs for weeks.",
          traits: ["3D parallelism", "Checkpoint every hour"]
        },
        {
          name: "Fine-tuning",
          note: "Adapts a base model with LoRA or full updates.",
          traits: ["Hours, not weeks", "Small GPU count"],
          model: { n: 3 }
        },
        {
          name: "Data-parallel",
          note: "Shards parameters and optimizer state across GPUs.",
          traits: ["FSDP or ZeRO", "Gradient all-reduce each step"],
          model: { n: 5 }
        }
      ],
      states: [
        {
          name: "Training",
          level: "ok",
          note: "Step 48,210 on 256 GPUs.",
          values: [48, 1.82]
        },
        {
          name: "Checkpointing",
          level: "busy",
          note: "Writing 1.1 TB of state.",
          values: [6, 1.82]
        },
        {
          name: "Loss spike",
          level: "warn",
          note: "Loss jumped; skipping the bad batch.",
          values: [47, 3.4]
        },
        {
          name: "Node failure",
          level: "crit",
          note: "Rank 112 NCCL timeout; restarting from step 48,000.",
          values: [0, 1.82]
        }
      ],
      indicators: [
        { name: "Model FLOPs utilization", unit: "%", max: 100 },
        { name: "Training loss", unit: "", max: 4 }
      ],
      actions: [
        {
          name: "Checkpoint",
          note: "Saves weights and optimizer state.",
          fx: "replicate"
        },
        {
          name: "Resume",
          note: "Restarts from the latest checkpoint.",
          fx: "flush"
        },
        { name: "Add nodes", note: "Grows the job elastically.", fx: "scale" }
      ],
      inputs: [
        {
          name: "Training data",
          note: "Tokenized shards streamed to GPUs.",
          via: ["s3"]
        },
        {
          name: "Job spec",
          note: "Image, resources, and hyperparameters.",
          via: ["k8s"]
        }
      ],
      outputs: [
        { name: "Checkpoint", note: "Sharded tensors.", via: ["s3"] },
        { name: "Gradient sync", note: "All-reduce across GPUs.", via: ["nccl"] },
        {
          name: "Run metrics",
          note: "Loss and throughput per step.",
          via: ["https"]
        }
      ]
    },
    {
      id: "model-registry",
      name: "Model Registry",
      cat: "ml",
      summary:
        "Versioned catalog of trained models with lineage and approval stages.",
      model: { kind: "tower", n: 4, drawers: true, mark: "tri" },
      types: [
        {
          name: "Versioned registry",
          note: "Every artifact gets an immutable version.",
          traits: ["Reproducible deploys", "Aliases like latest"]
        },
        {
          name: "Stage-gated",
          note: "Models move from staging to production by approval.",
          traits: ["Required reviewers", "Eval gates"],
          model: { n: 3 }
        },
        {
          name: "Catalog with lineage",
          note: "Links models to data, code, and runs.",
          traits: ["Audit trail", "Model cards"],
          model: { n: 5 }
        }
      ],
      states: [
        {
          name: "Synced",
          level: "ok",
          note: "612 versions of 48 models.",
          values: [612, 2]
        },
        {
          name: "Promotion in review",
          level: "busy",
          note: "ranker v22 awaiting 2 approvals.",
          values: [614, 6]
        },
        {
          name: "Unsigned artifact",
          level: "warn",
          note: "Uploaded without a signature; deploy blocked.",
          values: [618, 9]
        },
        {
          name: "Artifact store unreachable",
          level: "crit",
          note: "Deploys cannot pull weights.",
          values: [612, 0]
        }
      ],
      indicators: [
        { name: "Registered versions", unit: "", max: 2000 },
        { name: "Pending approvals", unit: "", max: 20 }
      ],
      actions: [
        {
          name: "Promote version",
          note: "Moves a version to production.",
          fx: "flush"
        },
        {
          name: "Sign artifact",
          note: "Attaches a signature and provenance.",
          fx: "spin"
        },
        {
          name: "Archive version",
          note: "Retires a version from serving.",
          fx: "evict"
        }
      ],
      inputs: [
        {
          name: "Model artifact",
          note: "Weights, config, and signature.",
          via: ["https", "s3"]
        }
      ],
      outputs: [
        {
          name: "Deploy event",
          note: "Version promoted to a stage.",
          via: ["https", "kafka"]
        },
        { name: "Artifact", note: "Weights pulled by servers.", via: ["s3"] }
      ]
    },
    {
      id: "experiment-tracker",
      name: "Experiment Tracker",
      cat: "ml",
      summary:
        "Records parameters, metrics, and artifacts for every training run.",
      model: { kind: "screen", style: "curve" },
      types: [
        {
          name: "Run tracking",
          note: "Logs metrics and parameters per run.",
          traits: ["Live charts", "Run comparison"]
        },
        {
          name: "Hyperparameter sweeps",
          note: "Launches and tracks search over parameters.",
          traits: ["Bayesian search", "Early stopping"],
          model: { style: "grid" }
        },
        {
          name: "Artifact lineage",
          note: "Tracks datasets and models each run used.",
          traits: ["Reproducibility", "Dataset versions"],
          model: { style: "waterfall" }
        }
      ],
      states: [
        {
          name: "Logging",
          level: "ok",
          note: "84 active runs.",
          values: [84, 12000]
        },
        {
          name: "Sweep running",
          level: "busy",
          note: "320 trials of learning-rate search.",
          values: [320, 41000]
        },
        {
          name: "Logging throttled",
          level: "warn",
          note: "Per-step logging over the rate limit.",
          values: [410, 49800]
        },
        {
          name: "Backend unavailable",
          level: "crit",
          note: "Runs buffering metrics locally.",
          values: [84, 0]
        }
      ],
      indicators: [
        { name: "Active runs", unit: "", max: 500 },
        { name: "Metrics logged per second", unit: "", max: 50000 }
      ],
      actions: [
        {
          name: "Compare runs",
          note: "Overlays metrics across runs.",
          fx: "scan"
        },
        {
          name: "Start sweep",
          note: "Launches trials in parallel.",
          fx: "scale"
        },
        {
          name: "Tag best run",
          note: "Marks a run for registration.",
          fx: "pulse"
        }
      ],
      inputs: [
        {
          name: "Metrics and parameters",
          note: "From training code.",
          via: ["https", "grpc"]
        }
      ],
      outputs: [
        { name: "Run artifacts", note: "Files and checkpoints.", via: ["s3"] },
        {
          name: "Comparison report",
          note: "Shared view of runs.",
          via: ["https"]
        }
      ]
    },
    {
      id: "labeling-service",
      name: "Labeling Service",
      cat: "ml",
      summary:
        "Collects human or model-generated labels for training and evaluation data.",
      model: { kind: "cards", n: 5 },
      types: [
        {
          name: "Human annotation",
          note: "Trained annotators label each item.",
          traits: ["Highest quality", "Slowest"]
        },
        {
          name: "Model-assisted",
          note: "A model pre-labels; humans correct.",
          traits: ["3–5× throughput", "Anchoring bias"],
          model: { n: 4 }
        },
        {
          name: "LLM as judge",
          note: "A model labels with a rubric.",
          traits: ["Fast and cheap", "Needs human spot checks"],
          model: { n: 6, fan: true }
        }
      ],
      states: [
        {
          name: "Labeling",
          level: "ok",
          note: "62 annotators on the intent dataset.",
          values: [3400, 91]
        },
        {
          name: "Queue backlog",
          level: "busy",
          note: "48,000 items waiting.",
          values: [3600, 90]
        },
        {
          name: "Low agreement",
          level: "warn",
          note: "Guidelines unclear for the refund intent.",
          values: [2900, 68]
        },
        {
          name: "Workforce paused",
          level: "crit",
          note: "Vendor contract lapsed.",
          values: [0, 91]
        }
      ],
      indicators: [
        { name: "Items labeled per hour", unit: "", max: 20000 },
        { name: "Annotator agreement", unit: "%", max: 100 }
      ],
      actions: [
        {
          name: "Assign batch",
          note: "Routes items to annotators.",
          fx: "shuffle"
        },
        {
          name: "Review disagreements",
          note: "Sends conflicting labels to an expert.",
          fx: "scan"
        },
        {
          name: "Export dataset",
          note: "Writes a versioned labeled set.",
          fx: "flush"
        }
      ],
      inputs: [
        {
          name: "Unlabeled items",
          note: "Text, images, or conversations.",
          via: ["s3", "https"]
        }
      ],
      outputs: [
        {
          name: "Labeled dataset",
          note: "Items with labels and confidence.",
          via: ["s3"]
        },
        {
          name: "Quality report",
          note: "Agreement and throughput by annotator.",
          via: ["https"]
        }
      ]
    },
    {
      id: "evaluation-harness",
      name: "Evaluation Harness",
      cat: "ml",
      summary:
        "Runs test suites against models and gates releases on the results.",
      model: { kind: "screen", style: "grid" },
      types: [
        {
          name: "Offline benchmarks",
          note: "Fixed test sets with exact-match or code scoring.",
          traits: ["Reproducible", "Can be overfit"]
        },
        {
          name: "LLM-as-judge evals",
          note: "A grader model scores open-ended answers.",
          traits: ["Scales to free text", "Judge bias"],
          model: { style: "bars" }
        },
        {
          name: "Online A/B",
          note: "Compares models on live traffic.",
          traits: ["Real user outcomes", "Takes days"],
          model: { style: "curve" }
        }
      ],
      states: [
        {
          name: "Passing",
          level: "ok",
          note: "Candidate beats baseline on 11 of 12 suites.",
          values: [94, 4200]
        },
        {
          name: "Running suite",
          level: "busy",
          note: "2,600 of 4,200 cases scored.",
          values: [61, 2600]
        },
        {
          name: "Regression",
          level: "warn",
          note: "Refusal rate up 6 points over baseline.",
          values: [86, 4200]
        },
        {
          name: "Suite failing",
          level: "crit",
          note: "Judge endpoint erroring; no scores.",
          values: [0, 0]
        }
      ],
      indicators: [
        { name: "Pass rate", unit: "%", max: 100 },
        { name: "Cases run", unit: "", max: 20000 }
      ],
      actions: [
        { name: "Run suite", note: "Scores a model on every case.", fx: "flush" },
        {
          name: "Compare to baseline",
          note: "Shows wins, losses, and ties.",
          fx: "scan"
        },
        {
          name: "Gate release",
          note: "Blocks promotion on regression.",
          fx: "block"
        }
      ],
      inputs: [
        {
          name: "Model endpoint",
          note: "Candidate under test.",
          via: ["openai", "grpc"]
        },
        { name: "Test set", note: "Versioned cases and rubrics.", via: ["s3"] }
      ],
      outputs: [
        {
          name: "Score report",
          note: "Per-suite metrics with confidence intervals.",
          via: ["https"]
        },
        {
          name: "Release verdict",
          note: "Pass or block for the registry.",
          via: ["https"]
        }
      ]
    },
    {
      id: "model-monitor",
      name: "Model Monitor",
      cat: "ml",
      summary: "Watches live predictions for drift and quality loss.",
      model: { kind: "screen", style: "wave" },
      types: [
        {
          name: "Data drift",
          note: "Compares input distributions to training.",
          traits: ["PSI and KS tests", "No labels needed"]
        },
        {
          name: "Prediction quality",
          note: "Scores predictions once labels arrive.",
          traits: ["True accuracy", "Delayed by label lag"],
          model: { style: "curve" }
        },
        {
          name: "LLM output quality",
          note: "Samples responses for grading.",
          traits: ["Hallucination rate", "Toxicity rate"],
          model: { style: "lines" }
        }
      ],
      states: [
        {
          name: "Stable",
          level: "ok",
          note: "All features within baseline.",
          values: [0.04, 93]
        },
        {
          name: "Collecting labels",
          level: "busy",
          note: "Waiting on 30-day outcomes.",
          values: [0.05, 93]
        },
        {
          name: "Drift detected",
          level: "warn",
          note: "device_type shifted after an app release.",
          values: [0.21, 88]
        },
        {
          name: "Quality collapse",
          level: "crit",
          note: "Precision fell to 61% after an upstream schema change.",
          values: [0.43, 61]
        }
      ],
      indicators: [
        { name: "Drift score (PSI)", unit: "", max: 0.5 },
        { name: "Accuracy", unit: "%", max: 100 }
      ],
      actions: [
        {
          name: "Trigger retrain",
          note: "Starts a training pipeline.",
          fx: "flush"
        },
        {
          name: "Recompute baseline",
          note: "Resets reference distributions.",
          fx: "scan"
        },
        {
          name: "Alert owners",
          note: "Notifies the model owners.",
          fx: "broadcast"
        }
      ],
      inputs: [
        {
          name: "Prediction log",
          note: "Inputs, outputs, and model version.",
          via: ["kafka"]
        },
        {
          name: "Ground-truth labels",
          note: "Outcomes joined by prediction ID.",
          via: ["s3"]
        }
      ],
      outputs: [
        {
          name: "Drift alert",
          note: "Feature, score, and window.",
          via: ["https"]
        },
        {
          name: "Retrain trigger",
          note: "Starts the training workflow.",
          via: ["https", "k8s"]
        }
      ]
    }
  ];
  