#!/usr/bin/env python3
"""
Script de Auditoría Automatizada (Compliance-as-Code) — Empresa INKA (Grupo 67)
Ejecuta pruebas técnicas activas (red, TLS, cabeceras HTTP, denegación de rutas,
autenticación web) e inspecciona AWS vía AWS CLI para generar un reporte JSON
compatible con la Plataforma de Gobernanza (darsr-grupo-mati-nico.pages.dev).
"""

import argparse
import datetime
import json
import shutil
import socket
import ssl
import subprocess
import urllib.error
import urllib.request


def run_aws_cli(args):
    """Ejecuta un comando AWS CLI y devuelve el objeto JSON parseado o un error."""
    if not shutil.which("aws"):
        return None, "AWS CLI no está instalado en este equipo."
    cmd = ["aws"] + args + ["--output", "json"]
    try:
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=20)
        if proc.returncode != 0:
            return None, proc.stderr.strip() or "Error ejecutando AWS CLI"
        return json.loads(proc.stdout), None
    except Exception as exc:
        return None, str(exc)


def check_port_closed(host, port, timeout=3.0):
    try:
        with socket.create_connection((host, port), timeout=timeout):
            return False, f"ALERTA: El puerto {port} respondió como ABIERTO en {host}."
    except (socket.timeout, ConnectionRefusedError, OSError) as exc:
        return True, f"Puerto {port} cerrado/filtrado en {host} ({type(exc).__name__})."


def check_http_redirect(host):
    conn = urllib.request.Request(f"http://{host}/", method="HEAD")

    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, req, fp, code, msg, headers, newurl):
            return None

    opener = urllib.request.build_opener(NoRedirect)
    try:
        resp = opener.open(conn, timeout=5)
        return False, f"HTTP 80 respondió código {resp.status} sin redirigir a HTTPS."
    except urllib.error.HTTPError as e:
        loc = e.headers.get("Location", "")
        if e.code in (301, 302, 307, 308) and loc.startswith("https://"):
            return True, f"HTTP {e.code} redirige correctamente hacia {loc}"
        return False, f"HTTP {e.code} con Location='{loc}'"
    except Exception as exc:
        return False, f"Error consultando HTTP 80: {exc}"


def check_https_and_headers(host):
    ctx = ssl.create_default_context()
    ctx.check_hostname = False
    ctx.verify_mode = ssl.CERT_NONE

    req = urllib.request.Request(f"https://{host}/index.php", method="GET")
    try:
        with urllib.request.urlopen(req, context=ctx, timeout=6) as resp:
            headers = {k.lower(): v for k, v in resp.headers.items()}
            required = ["x-frame-options", "x-content-type-options", "content-security-policy", "strict-transport-security"]
            missing = [h for h in required if h not in headers]
            if not missing:
                return True, f"HTTPS 200 OK con cabeceras defensivas completas ({', '.join(required)})."
            return False, f"HTTPS activo, pero faltan cabeceras: {', '.join(missing)}"
    except Exception as exc:
        return False, f"Fallo al conectar por HTTPS a {host}: {exc}"


def check_sensitive_paths(host):
    ctx = ssl.create_default_context()
    ctx.check_hostname = False
    ctx.verify_mode = ssl.CERT_NONE

    paths = ["/.env", "/config.php", "/config.php.bak", "/inka_db.sql"]
    exposed = []
    details = []

    for p in paths:
        req = urllib.request.Request(f"https://{host}{p}", method="HEAD")
        try:
            with urllib.request.urlopen(req, context=ctx, timeout=5) as resp:
                exposed.append(f"{p} (HTTP {resp.status})")
        except urllib.error.HTTPError as e:
            if e.code in (403, 404):
                details.append(f"{p}->HTTP {e.code}")
            else:
                exposed.append(f"{p} (HTTP {e.code})")
        except Exception as exc:
            details.append(f"{p}->Error({exc})")

    if not exposed:
        return True, "Rutas sensibles bloqueadas: " + ", ".join(details)
    return False, "ARCHIVOS EXPUESTOS: " + ", ".join(exposed)


def check_admin_auth(host):
    ctx = ssl.create_default_context()
    ctx.check_hostname = False
    ctx.verify_mode = ssl.CERT_NONE

    req = urllib.request.Request(f"https://{host}/admin.php", method="GET")
    try:
        with urllib.request.urlopen(req, context=ctx, timeout=6) as resp:
            body = resp.read().decode("utf-8", errors="ignore")
            if "Listado General de Pedidos" in body or "16.842.319-4" in body:
                return False, "CRITICAL: admin.php expone datos personales sin autenticación."
            if "Autenticación de Administrador" in body or 'name="password"' in body:
                return True, "admin.php exige credenciales administrativas y oculta datos PII."
            return False, "Respuesta inesperada en admin.php."
    except Exception as exc:
        return False, f"Error verificando admin.php: {exc}"


def main():
    parser = argparse.ArgumentParser(description="Auditoría Compliance-as-Code Empresa INKA Grupo 67")
    parser.add_argument("--web-ip", default="3.238.239.150", help="IP pública del servidor web EC2")
    parser.add_argument("--vpc-cidr", default="10.67.0.0/16", help="CIDR de la VPC del Grupo 67")
    parser.add_argument("--trail-name", default="trail-inka-g67", help="Nombre del Trail de AWS CloudTrail")
    parser.add_argument("--out", default="resultado_auditoria_g67.json", help="Archivo JSON de salida")
    args = parser.parse_args()

    pruebas = []

    # 1. Pruebas activas de red y aplicación web
    ok_3306, ev_3306 = check_port_closed(args.web_ip, 3306)
    pruebas.append({
        "id": "CHK-01",
        "nombre": "Puerto 3306 (MariaDB) inaccesible desde Internet",
        "controlesSoA": ["A.8.20", "A.8.22"],
        "resultado": "CUMPLE" if ok_3306 else "NO CUMPLE",
        "evidencia": ev_3306
    })

    ok_redir, ev_redir = check_http_redirect(args.web_ip)
    pruebas.append({
        "id": "CHK-02",
        "nombre": "Redirección permanente HTTP (80) hacia HTTPS (443)",
        "controlesSoA": ["A.8.21", "A.8.24"],
        "resultado": "CUMPLE" if ok_redir else "NO CUMPLE",
        "evidencia": ev_redir
    })

    ok_hdr, ev_hdr = check_https_and_headers(args.web_ip)
    pruebas.append({
        "id": "CHK-03",
        "nombre": "Cifrado TLS activo y cabeceras HTTP defensivas",
        "controlesSoA": ["A.8.9", "A.8.24", "A.8.26"],
        "resultado": "CUMPLE" if ok_hdr else "NO CUMPLE",
        "evidencia": ev_hdr
    })

    ok_sens, ev_sens = check_sensitive_paths(args.web_ip)
    pruebas.append({
        "id": "CHK-04",
        "nombre": "Denegación de acceso a archivos sensibles (.env, config.php, .bak, .sql)",
        "controlesSoA": ["A.5.17", "A.8.9", "A.8.28"],
        "resultado": "CUMPLE" if ok_sens else "NO CUMPLE",
        "evidencia": ev_sens
    })

    ok_adm, ev_adm = check_admin_auth(args.web_ip)
    pruebas.append({
        "id": "CHK-05",
        "nombre": "Autenticación obligatoria en panel administrativo (admin.php)",
        "controlesSoA": ["A.5.15", "A.5.34", "A.8.3", "A.8.5"],
        "resultado": "CUMPLE" if ok_adm else "NO CUMPLE",
        "evidencia": ev_adm
    })

    # 2. Inspección de infraestructura AWS vía AWS CLI
    vpcs_data, err_vpc = run_aws_cli(["ec2", "describe-vpcs", "--filters", f"Name=cidr,Values={args.vpc_cidr}"])
    vpc_id = None
    if vpcs_data and vpcs_data.get("Vpcs"):
        vpc_id = vpcs_data["Vpcs"][0]["VpcId"]
        pruebas.append({
            "id": "CHK-06",
            "nombre": f"VPC segmentada {args.vpc_cidr} operativa",
            "controlesSoA": ["A.5.23", "A.8.22"],
            "resultado": "CUMPLE",
            "evidencia": f"VPC {vpc_id} encontrada con CIDR {args.vpc_cidr}."
        })
    else:
        pruebas.append({
            "id": "CHK-06",
            "nombre": f"VPC segmentada {args.vpc_cidr} operativa",
            "controlesSoA": ["A.5.23", "A.8.22"],
            "resultado": "NO CUMPLE",
            "evidencia": f"No se pudo validar VPC {args.vpc_cidr}: {err_vpc}"
        })

    # Verificar instancias EC2 y volúmenes EBS cifrados
    if vpc_id:
        inst_data, _ = run_aws_cli(["ec2", "describe-instances", "--filters", f"Name=vpc-id,Values={vpc_id}", "Name=instance-state-name,Values=running"])
        vol_ids = []
        db_private_ok = False
        db_ev = "No se encontró instancia en subred privada 10.67.2.0/24."

        for res in (inst_data or {}).get("Reservations", []):
            for inst in res.get("Instances", []):
                priv_ip = inst.get("PrivateIpAddress", "")
                pub_ip = inst.get("PublicIpAddress")
                for bdm in inst.get("BlockDeviceMappings", []):
                    if "Ebs" in bdm:
                        vol_ids.append(bdm["Ebs"]["VolumeId"])
                if priv_ip.startswith("10.67.2."):
                    if not pub_ip:
                        db_private_ok = True
                        db_ev = f"Instancia {inst['InstanceId']} ({priv_ip}) aislada sin IP pública."
                    else:
                        db_private_ok = False
                        db_ev = f"ALERTA: Instancia BD {inst['InstanceId']} tiene IP pública {pub_ip}."

        pruebas.append({
            "id": "CHK-07",
            "nombre": "Base de datos aislada en subred privada sin IP pública",
            "controlesSoA": ["A.8.20", "A.8.22"],
            "resultado": "CUMPLE" if db_private_ok else "NO CUMPLE",
            "evidencia": db_ev
        })

        # Verificar cifrado EBS
        if vol_ids:
            vols_data, _ = run_aws_cli(["ec2", "describe-volumes", "--volume-ids"] + vol_ids)
            unencrypted = [v["VolumeId"] for v in (vols_data or {}).get("Volumes", []) if not v.get("Encrypted")]
            ok_ebs = len(unencrypted) == 0
            ev_ebs = f"Todos los volúmenes EBS ({', '.join(vol_ids)}) están cifrados (Encrypted=True)." if ok_ebs else f"Volúmenes sin cifrar: {', '.join(unencrypted)}"
        else:
            ok_ebs = False
            ev_ebs = "No se detectaron volúmenes EBS asociados."

        pruebas.append({
            "id": "CHK-08",
            "nombre": "Cifrado en reposo AES-256 en volúmenes EBS",
            "controlesSoA": ["A.8.24"],
            "resultado": "CUMPLE" if ok_ebs else "NO CUMPLE",
            "evidencia": ev_ebs
        })

        # Verificar Security Groups
        sgs_data, _ = run_aws_cli(["ec2", "describe-security-groups", "--filters", f"Name=vpc-id,Values={vpc_id}"])
        sg_ok = False
        sg_ev = "No se verificó regla de mínimo privilegio en puerto 3306."
        for sg in (sgs_data or {}).get("SecurityGroups", []):
            for perm in sg.get("IpPermissions", []):
                if perm.get("FromPort") == 3306:
                    open_world = any(r.get("CidrIp") == "0.0.0.0/0" for r in perm.get("IpRanges", []))
                    pair_groups = [p.get("GroupId") for p in perm.get("UserIdGroupPairs", [])]
                    if not open_world and pair_groups:
                        sg_ok = True
                        sg_ev = f"SG {sg['GroupId']} restringe TCP 3306 exclusivamente al SG {pair_groups[0]}."
                    else:
                        sg_ok = False
                        sg_ev = f"ALERTA: SG {sg['GroupId']} expone puerto 3306 a rangos abiertos."

        pruebas.append({
            "id": "CHK-09",
            "nombre": "Security Groups bajo mínimo privilegio (3306 solo desde SG Web)",
            "controlesSoA": ["A.8.2", "A.8.20"],
            "resultado": "CUMPLE" if sg_ok else "NO CUMPLE",
            "evidencia": sg_ev
        })
    else:
        for cid, cname, csoa in [
            ("CHK-07", "Base de datos aislada en subred privada sin IP pública", ["A.8.20", "A.8.22"]),
            ("CHK-08", "Cifrado en reposo AES-256 en volúmenes EBS", ["A.8.24"]),
            ("CHK-09", "Security Groups bajo mínimo privilegio (3306 solo desde SG Web)", ["A.8.2", "A.8.20"])
        ]:
            pruebas.append({
                "id": cid,
                "nombre": cname,
                "controlesSoA": csoa,
                "resultado": "NO CUMPLE",
                "evidencia": f"Requiere credenciales AWS CLI activas ({err_vpc})."
            })

    # Verificar CloudTrail
    ct_data, err_ct = run_aws_cli(["cloudtrail", "get-trail-status", "--name", args.trail_name])
    if ct_data and ct_data.get("IsLogging") is True:
        pruebas.append({
            "id": "CHK-10",
            "nombre": f"Trazabilidad activa en AWS CloudTrail ({args.trail_name})",
            "controlesSoA": ["A.5.1", "A.5.18", "A.8.15", "A.8.25"],
            "resultado": "CUMPLE",
            "evidencia": f"Trail {args.trail_name} activo con IsLogging=True."
        })
    else:
        pruebas.append({
            "id": "CHK-10",
            "nombre": f"Trazabilidad activa en AWS CloudTrail ({args.trail_name})",
            "controlesSoA": ["A.5.1", "A.5.18", "A.8.15", "A.8.25"],
            "resultado": "NO CUMPLE",
            "evidencia": f"No se confirmó estado activo de {args.trail_name}: {err_ct}"
        })

    reporte = {
        "meta": {
            "grupo": 67,
            "fechaEjecucion": datetime.datetime.now().isoformat(),
            "webPublicIp": args.web_ip,
            "vpcCidr": args.vpc_cidr,
            "herramientas": ["AWS CLI", "Python Socket/SSL/HTTP"]
        },
        "pruebas": pruebas
    }

    with open(args.out, "w", encoding="utf-8") as f:
        json.dump(reporte, f, ensure_ascii=False, indent=2)

    cumplen = sum(1 for p in pruebas if p["resultado"] == "CUMPLE")
    print(f"[+] Auditoría finalizada: {cumplen}/{len(pruebas)} controles en estado CUMPLE.")
    print(f"[+] Resultado exportado en: {args.out}")


if __name__ == "__main__":
    main()
