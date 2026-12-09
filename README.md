# Plataforma de Gobernanza Activa y Migración Segura a AWS — Empresa INKA (Grupo 67)

**Asignatura:** Diseño de Arquitectura de Redes Seguras (INACAP La Serena)  
**Docente:** Marcos Rodríguez Cerda  
**Integrantes:** Nicolás Godoy (`nikalvito`) y Matías (`Mati`)  
**URL Plataforma Publicada (Cloudflare Pages):** https://darsr-grupo-mati-nico.pages.dev  
**URL Repositorio GitHub:** https://github.com/nikalvito/darsr-grupo-mati-nico  

---

## 1. Estructura del Repositorio

* **`/` (Rama `main`):** Plataforma web estática de Gobernanza Activa y Cumplimiento (`index.html`, `styles.css`, `app.js`) desplegada en Cloudflare Pages, con generación automática de informe técnico en PDF (Secciones 0 a 9).
* **`/data/proyecto-grupo67.json`:** Base de conocimiento estructurada con inventario de activos on-premise/cloud, hallazgos técnicos (`H-G67-01` a `H-G67-12`), Matriz de Responsabilidad Compartida, Declaración de Aplicabilidad (SoA ISO/IEC 27001:2022), plan de migración y políticas de seguridad.
* **`/scripts/auditoria_inka_g67.py`:** Script de auditoría técnica automatizada (Compliance-as-Code) utilizando AWS CLI y verificaciones activas de red, TLS, cabeceras HTTP y denegación de rutas sensibles.
* **`/app-inka/` (Rama `proyecto-arreglado`):** Código fuente remediado de la plataforma comercial PHP/MariaDB de Empresa INKA desplegado en AWS EC2.
* **`/app-inka/` (Rama `proyecto-viejo`):** Código fuente original vulnerable entregado para diagnóstico ofensivo inicial.

---

## 2. Arquitectura Destino en AWS (Grupo 67)

* **VPC:** `vpc-inka-g67` (`10.67.0.0/16`) en `us-east-1`
* **Subred Pública:** `subred-publica-web-g67` (`10.67.1.0/24`) — Instancia `ec2-web-inka-g67` (`3.238.239.150` / `10.67.1.10`) con Apache 2.4 + PHP 8.3 sobre HTTPS (puerto 443) y volumen EBS cifrado.
* **Subred Privada:** `subred-privada-db-g67` (`10.67.2.0/24`) — Instancia `ec2-db-inka-g67` (`10.67.2.20`, sin IP pública) con MariaDB 10.11, base `inka_g67`, usuario mínimo privilegio `'inka_app'@'10.67.1.%'` y volumen EBS cifrado.
* **Gobernanza y Auditoría:** AWS CloudTrail (`trail-inka-g67`), Security Groups bajo mínimo privilegio y rol IAM `LabRole`.

---

## 3. Ejecución del Script de Auditoría Automatizada

```bash
python3 scripts/auditoria_inka_g67.py --web-ip 3.238.239.150 --vpc-cidr 10.67.0.0/16 --trail-name trail-inka-g67 --out resultado_auditoria_g67.json
```

El archivo `resultado_auditoria_g67.json` generado se carga directamente en el módulo **8. Compliance Check** de la plataforma web para evaluar automáticamente el estado `CUMPLE` / `NO CUMPLE` de los controles de la SoA.
