<?php
declare(strict_types=1);

require_once 'config.php';
require_once 'security.php';

startSecureSession();
sendSecurityHeaders(false);

if (!isset($_SESSION['carrito']) || !is_array($_SESSION['carrito'])) {
    $_SESSION['carrito'] = [];
}

$alerta = '';
$tipoAlerta = 'success';

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    if (!verifyCsrfToken($_POST['csrf_token'] ?? null)) {
        $alerta = 'Token de seguridad inválido. Recargue la página e intente nuevamente.';
        $tipoAlerta = 'error';
    } elseif (isset($_POST['eliminar_id'])) {
        $delId = (int)$_POST['eliminar_id'];
        unset($_SESSION['carrito'][$delId]);
        $alerta = 'Producto eliminado del carrito.';
    } elseif (isset($_POST['vaciar'])) {
        $_SESSION['carrito'] = [];
        $alerta = 'El carrito ha sido vaciado.';
    }
}

$items = [];
$totalGeneral = 0;

if (!empty($_SESSION['carrito'])) {
    $conn = getDBConnection();
    $ids = array_values(array_filter(array_map('intval', array_keys($_SESSION['carrito'])), fn(int $id): bool => $id > 0));

    if (!empty($ids)) {
        $placeholders = implode(',', array_fill(0, count($ids), '?'));
        $types = str_repeat('i', count($ids));

        $stmt = $conn->prepare("SELECT id, nombre, precio, stock FROM productos WHERE id IN ($placeholders)");
        $stmt->bind_param($types, ...$ids);
        $stmt->execute();
        $res = $stmt->get_result();

        $carritoActualizado = [];
        while ($row = $res->fetch_assoc()) {
            $id = (int)$row['id'];
            $stock = (int)$row['stock'];
            $cantSolicitada = (int)($_SESSION['carrito'][$id] ?? 0);

            if ($stock <= 0 || $cantSolicitada <= 0) {
                $alerta = 'Uno o más productos sin stock fueron removidos automáticamente del carrito.';
                $tipoAlerta = 'error';
                continue;
            }

            if ($cantSolicitada > $stock) {
                $cantSolicitada = $stock;
                $alerta = 'Se ajustaron las cantidades según el stock disponible en bodega.';
                $tipoAlerta = 'error';
            }

            $carritoActualizado[$id] = $cantSolicitada;
            $subtotal = (int)$row['precio'] * $cantSolicitada;
            $totalGeneral += $subtotal;

            $items[] = [
                'id'       => $id,
                'nombre'   => $row['nombre'],
                'precio'   => (int)$row['precio'],
                'cantidad' => $cantSolicitada,
                'subtotal' => $subtotal,
            ];
        }
        $_SESSION['carrito'] = $carritoActualizado;
    } else {
        $_SESSION['carrito'] = [];
    }
}

$totalItems = array_sum($_SESSION['carrito']);
$csrfToken = getCsrfToken();
?>
<!DOCTYPE html>
<html lang="es">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Empresa INKA | Carrito de Operaciones</title>
    <link rel="stylesheet" href="styles.css">
</head>
<body>
<header>
    <div>
        <h1>EMPRESA INKA</h1>
        <span class="subtitle">Carrito de Operaciones Corporativas</span>
    </div>
    <nav>
        <a href="index.php">Catálogo</a>
        <a href="carrito.php">Carrito (<?php echo (int)$totalItems; ?>)</a>
        <a href="admin.php">Administración</a>
    </nav>
</header>

<div class="container">
    <?php if ($alerta !== ''): ?>
        <div class="alert <?php echo $tipoAlerta === 'error' ? 'alert-error' : 'alert-success'; ?>">
            <?php echo e($alerta); ?>
        </div>
    <?php endif; ?>

    <div class="card">
        <h2>Detalle del Carrito</h2>
        <?php if (empty($items)): ?>
            <p style="margin: 1rem 0; color:#475569;">No existen productos seleccionados en su carrito.</p>
            <a href="index.php" class="btn">Volver al catálogo</a>
        <?php else: ?>
            <table>
                <thead>
                    <tr>
                        <th>Producto / Servicio</th>
                        <th>Precio Unitario</th>
                        <th>Cantidad</th>
                        <th>Subtotal</th>
                        <th>Acción</th>
                    </tr>
                </thead>
                <tbody>
                    <?php foreach ($items as $item): ?>
                        <tr>
                            <td><?php echo e($item['nombre']); ?></td>
                            <td>$<?php echo number_format($item['precio'], 0, ',', '.'); ?></td>
                            <td><?php echo (int)$item['cantidad']; ?></td>
                            <td>$<?php echo number_format($item['subtotal'], 0, ',', '.'); ?></td>
                            <td>
                                <form method="POST" action="carrito.php" style="display:inline;">
                                    <input type="hidden" name="csrf_token" value="<?php echo e($csrfToken); ?>">
                                    <input type="hidden" name="eliminar_id" value="<?php echo (int)$item['id']; ?>">
                                    <button type="submit" class="btn btn-danger" style="padding:0.35rem 0.7rem;">Quitar</button>
                                </form>
                            </td>
                        </tr>
                    <?php endforeach; ?>
                </tbody>
            </table>

            <div style="margin-top: 1.5rem; display:flex; justify-content:space-between; align-items:center;">
                <h3>Total Pedido: $<?php echo number_format($totalGeneral, 0, ',', '.'); ?> CLP</h3>
                <div>
                    <form method="POST" action="carrito.php" style="display:inline; margin-right:0.5rem;">
                        <input type="hidden" name="csrf_token" value="<?php echo e($csrfToken); ?>">
                        <button type="submit" name="vaciar" value="1" class="btn btn-danger">Vaciar carrito</button>
                    </form>
                    <a href="checkout.php" class="btn btn-success">Continuar a Checkout</a>
                </div>
            </div>
        <?php endif; ?>
    </div>
</div>
</body>
</html>