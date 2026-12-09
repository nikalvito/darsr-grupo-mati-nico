<?php
declare(strict_types=1);

require_once 'config.php';
require_once 'security.php';

startSecureSession();
sendSecurityHeaders(true);

if (empty($_SESSION['carrito']) || !is_array($_SESSION['carrito'])) {
    header('Location: index.php');
    exit;
}

$conn = getDBConnection();
$ids = array_values(array_filter(array_map('intval', array_keys($_SESSION['carrito'])), fn(int $id): bool => $id > 0));

if (empty($ids)) {
    $_SESSION['carrito'] = [];
    header('Location: index.php');
    exit;
}

$placeholders = implode(',', array_fill(0, count($ids), '?'));
$types = str_repeat('i', count($ids));

$stmt = $conn->prepare("SELECT id, nombre, precio, stock FROM productos WHERE id IN ($placeholders)");
$stmt->bind_param($types, ...$ids);
$stmt->execute();
$res = $stmt->get_result();

$items = [];
$total = 0;
while ($row = $res->fetch_assoc()) {
    $id = (int)$row['id'];
    $cant = (int)($_SESSION['carrito'][$id] ?? 0);
    if ($cant > 0 && (int)$row['stock'] > 0) {
        $cantFinal = min($cant, (int)$row['stock']);
        $subtotal = (int)$row['precio'] * $cantFinal;
        $total += $subtotal;
        $items[] = [
            'id'       => $id,
            'nombre'   => $row['nombre'],
            'precio'   => (int)$row['precio'],
            'cantidad' => $cantFinal,
            'subtotal' => $subtotal,
        ];
    }
}

if (empty($items)) {
    $_SESSION['carrito'] = [];
    header('Location: carrito.php');
    exit;
}

$error = '';
$pedidoId = null;
$nombre = '';
$rut = '';
$email = '';
$telefono = '';
$direccion = '';

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $nombre = trim((string)($_POST['nombre'] ?? ''));
    $rut = trim((string)($_POST['rut'] ?? ''));
    $email = trim((string)($_POST['email'] ?? ''));
    $telefono = trim((string)($_POST['telefono'] ?? ''));
    $direccion = trim((string)($_POST['direccion'] ?? ''));

    if (!verifyCsrfToken($_POST['csrf_token'] ?? null)) {
        $error = 'Sesión de formulario expirada. Por favor, vuelva a confirmar el pedido.';
    } elseif ($nombre === '' || $rut === '' || $email === '' || $telefono === '' || $direccion === '') {
        $error = 'Todos los campos de identificación y despacho son obligatorios.';
    } elseif (mb_strlen($nombre) > 150 || mb_strlen($email) > 150 || mb_strlen($telefono) > 30 || mb_strlen($direccion) > 255) {
        $error = 'Uno o más campos exceden la longitud máxima permitida.';
    } elseif (!validarRutChileno($rut)) {
        $error = 'El RUT ingresado no es válido. Verifique el dígito verificador.';
    } elseif (filter_var($email, FILTER_VALIDATE_EMAIL) === false) {
        $error = 'El correo electrónico corporativo ingresado no tiene un formato válido.';
    } elseif (!preg_match('/^\+?[0-9\s\-]{8,20}$/', $telefono)) {
        $error = 'El teléfono de contacto debe contener entre 8 y 20 caracteres numéricos válidos.';
    } else {
        $rutFormateado = formatearRut($rut);
        $conn->begin_transaction();

        try {
            $stmtLock = $conn->prepare("SELECT id, nombre, precio, stock FROM productos WHERE id IN ($placeholders) FOR UPDATE");
            $stmtLock->bind_param($types, ...$ids);
            $stmtLock->execute();
            $lockedRes = $stmtLock->get_result();

            $productosBloqueados = [];
            while ($r = $lockedRes->fetch_assoc()) {
                $productosBloqueados[(int)$r['id']] = $r;
            }

            $totalVerificado = 0;
            $itemsVerificados = [];

            foreach ($items as $it) {
                $pid = $it['id'];
                if (!isset($productosBloqueados[$pid])) {
                    throw new RuntimeException('Uno de los productos ya no está disponible.');
                }
                $stockActual = (int)$productosBloqueados[$pid]['stock'];
                $precioActual = (int)$productosBloqueados[$pid]['precio'];

                if ($stockActual < $it['cantidad']) {
                    throw new RuntimeException('Stock insuficiente para "' . $productosBloqueados[$pid]['nombre'] . '". Disponible: ' . $stockActual . '.');
                }

                $totalVerificado += ($precioActual * $it['cantidad']);
                $itemsVerificados[] = [
                    'id'       => $pid,
                    'cantidad' => $it['cantidad'],
                    'precio'   => $precioActual,
                ];
            }

            $stmtCli = $conn->prepare('INSERT INTO clientes (nombre, rut, email, telefono, direccion) VALUES (?, ?, ?, ?, ?)');
            $stmtCli->bind_param('sssss', $nombre, $rutFormateado, $email, $telefono, $direccion);
            $stmtCli->execute();
            $clienteId = (int)$conn->insert_id;

            $estado = 'Registrado';
            $stmtPed = $conn->prepare('INSERT INTO pedidos (cliente_id, total, estado) VALUES (?, ?, ?)');
            $stmtPed->bind_param('iis', $clienteId, $totalVerificado, $estado);
            $stmtPed->execute();
            $pedidoId = (int)$conn->insert_id;

            $stmtDet = $conn->prepare('INSERT INTO detalle_pedido (pedido_id, producto_id, cantidad, precio) VALUES (?, ?, ?, ?)');
            $stmtStk = $conn->prepare('UPDATE productos SET stock = stock - ? WHERE id = ? AND stock >= ?');

            foreach ($itemsVerificados as $itVer) {
                $stmtDet->bind_param('iiii', $pedidoId, $itVer['id'], $itVer['cantidad'], $itVer['precio']);
                $stmtDet->execute();

                $stmtStk->bind_param('iii', $itVer['cantidad'], $itVer['id'], $itVer['cantidad']);
                $stmtStk->execute();

                if ($stmtStk->affected_rows !== 1) {
                    throw new RuntimeException('No fue posible descontar el inventario del producto.');
                }
            }

            $conn->commit();
            $total = $totalVerificado;
            $_SESSION['carrito'] = [];
        } catch (RuntimeException $re) {
            $conn->rollback();
            $error = $re->getMessage();
        } catch (Throwable $e) {
            $conn->rollback();
            error_log('ERROR [INKA-CHECKOUT]: ' . $e->getMessage());
            $error = 'No fue posible procesar la orden de compra en este momento. Intente nuevamente.';
        }
    }
}

$csrfToken = getCsrfToken();
?>
<!DOCTYPE html>
<html lang="es">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Empresa INKA | Finalizar Compra</title>
    <link rel="stylesheet" href="styles.css">
</head>
<body>
<header>
    <div>
        <h1>EMPRESA INKA</h1>
        <span class="subtitle">Registro de Orden de Compra</span>
    </div>
    <nav>
        <a href="index.php">Catálogo</a>
        <a href="carrito.php">Carrito</a>
        <a href="admin.php">Administración</a>
    </nav>
</header>

<div class="container">
    <?php if ($pedidoId !== null): ?>
        <div class="card">
            <div class="alert alert-success">
                Orden de compra <strong>#<?php echo (int)$pedidoId; ?></strong> registrada exitosamente por un total de <strong>$<?php echo number_format($total, 0, ',', '.'); ?> CLP</strong>.
            </div>
            <a href="index.php" class="btn">Volver al catálogo</a>
        </div>
    <?php else: ?>
        <?php if ($error !== ''): ?>
            <div class="alert alert-error"><?php echo e($error); ?></div>
        <?php endif; ?>

        <div class="card">
            <h2>Datos Personales y Facturación del Cliente</h2>
            <p style="color:#475569; margin-bottom:1rem;">Total a pagar: <strong>$<?php echo number_format($total, 0, ',', '.'); ?> CLP</strong></p>

            <form method="POST" action="checkout.php">
                <input type="hidden" name="csrf_token" value="<?php echo e($csrfToken); ?>">
                <div class="form-group">
                    <label for="nombre">Nombre Completo o Razón Social</label>
                    <input type="text" id="nombre" name="nombre" maxlength="150" value="<?php echo e($nombre); ?>" required>
                </div>
                <div class="form-group">
                    <label for="rut">RUT</label>
                    <input type="text" id="rut" name="rut" maxlength="20" placeholder="12.345.678-9" value="<?php echo e($rut); ?>" required>
                </div>
                <div class="form-group">
                    <label for="email">Correo Electrónico Corporativo</label>
                    <input type="email" id="email" name="email" maxlength="150" value="<?php echo e($email); ?>" required>
                </div>
                <div class="form-group">
                    <label for="telefono">Teléfono de Contacto</label>
                    <input type="text" id="telefono" name="telefono" maxlength="30" placeholder="+56 9 1234 5678" value="<?php echo e($telefono); ?>" required>
                </div>
                <div class="form-group">
                    <label for="direccion">Dirección de Despacho / Facturación</label>
                    <input type="text" id="direccion" name="direccion" maxlength="255" value="<?php echo e($direccion); ?>" required>
                </div>
                <button type="submit" class="btn btn-success">Confirmar Pedido</button>
            </form>
        </div>
    <?php endif; ?>
</div>
</body>
</html>