{{- define "shorted-api.labels" -}}
app.kubernetes.io/part-of: shorted
app.kubernetes.io/managed-by: {{ .Release.Service }}
helm.sh/chart: {{ .Chart.Name }}-{{ .Chart.Version }}
{{- end -}}

{{- define "shorted-api.wifAudience" -}}
//iam.googleapis.com/projects/{{ .projectNumber }}/locations/global/workloadIdentityPools/{{ .pool }}/providers/{{ .provider }}
{{- end -}}
