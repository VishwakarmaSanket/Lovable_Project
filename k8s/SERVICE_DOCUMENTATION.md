# Kubernetes Configuration

## Manifests

| File | Resource and role |
| --- | --- |
| `sandbox-deployment.yml` | Runs the static sandbox control-plane API with ServiceAccount `resource-manager`. |
| `sandbox-service.yml` | ClusterIP exposing the control-plane API on port `80` to container port `3000`. |
| `router-deployment.yml` | Runs the router and probes `/api/status/healthz` and `/api/status/readyz`. |
| `router-service.yml` | ClusterIP exposing router container port `3000` as Service port `80`. |
| `ingress.yml` | Routes `/api/sandbox`, `*.preview.localhost`, and `*.agent.localhost`. |
| `sandbox-rbac.yml` | Grants the control plane Pod access to create/list/watch/delete Pods and Services. |

## Routing

| Request match | Backend |
| --- | --- |
| `/api/sandbox` | `sandbox-service:80` -> control-plane `3000` |
| `*.preview.localhost` | `router-service:80` -> router `3000` |
| `*.agent.localhost` | `router-service:80` -> router `3000` |

## RBAC flow

1. The sandbox Deployment runs as `resource-manager`.
2. The Role allows core API access to Pods and Services.
3. The RoleBinding attaches that Role to the ServiceAccount.
4. The server uses the permission to create dynamic sandbox resources.

## Operational assumptions

- NGINX Ingress controller is installed.
- Wildcard local hostnames resolve to the Ingress endpoint.
- Required images are available to cluster nodes.
- Dynamic resources use namespace `default`.
