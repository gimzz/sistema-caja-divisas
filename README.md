# Sistema de Caja, Divisas y Control Anti-Falsificación

Aplicación web Full-Stack construida con **Nuxt (v3/v4 compatibility mode), TypeScript, Tailwind CSS y Supabase (PostgreSQL + Auth)**, diseñada para operar en mostrador (Mobile-First) y lista para desplegarse en **Vercel**.

## Capacidades Principales
- **Trazabilidad de billetes USD:** Registro de seriales normalizados (`UPPER(TRIM)`), denominación (`$1` a `$100`), cliente que entrega el billete y búsqueda instantánea (exacta o parcial con índice `pg_trgm`).
- **Control de flujo de caja dual:** Saldo en tiempo real de **Efectivo USD en caja** (desglosado por denominación) y **Saldo en Banco (Bs.D)** mediante la vista `vw_account_summary`.
- **Operaciones atómicas en PostgreSQL:** Ventas (`sp_register_sale`) y compras de USD físicos (`sp_register_usd_purchase`) ejecutadas como transacciones atómicas en el servidor de base de datos.
- **Calculadora interactiva de poder de compra:** Gestión de tasas de referencia **Euro (EUR)** y **USDT** con cálculo en vivo de cuántos USD pueden comprarse con el saldo disponible en banco.
- **Seguridad con RLS:** Row Level Security habilitado en todas las tablas, restringiendo lectura y escritura exclusivamente a usuarios autenticados.

---

## 1. Configuración de Base de Datos en Supabase

1. Crea un proyecto nuevo en [Supabase](https://supabase.com/).
2. Abre **SQL Editor** en el panel de Supabase.
3. Copia y pega el contenido completo de [`supabase/schema.sql`](./supabase/schema.sql) y haz clic en **Run**.
   - Esto creará las tablas normalizadas (3FN), índices (`B-Tree`, `GIN pg_trgm`, unicidad parcial para billetes activos `IN_HAND`), triggers de normalización, la vista `vw_account_summary`, las funciones RPC `sp_register_sale` y `sp_register_usd_purchase`, y todas las políticas RLS.
4. Crea tu usuario administrador privado en **Authentication -> Users -> Add user -> Create new user** (ingresa correo y contraseña y marca *Auto Confirm User*).
5. (Opcional recomendado) En **Authentication -> Providers -> Email**, desactiva el registro público si solo tú usarás la herramienta.
6. Obtén las credenciales en **Project Settings -> API**:
   - **Project URL** (`SUPABASE_URL`)
   - **anon public key** (`SUPABASE_KEY`)

---

## 2. Desarrollo Local

```bash
# 1. Instalar dependencias
npm install

# 2. Configurar variables de entorno
cp .env.example .env
# Edita .env con tu SUPABASE_URL y SUPABASE_KEY

# 3. Iniciar servidor de desarrollo
npm run dev
```

Abre `http://localhost:3000` e inicia sesión con el usuario creado en Supabase Auth.

---

## 3. Despliegue en Vercel

1. Sube la carpeta `sistema-caja-divisas` (o el repositorio) a GitHub, GitLab o Bitbucket.
2. En [Vercel](https://vercel.com/), selecciona **Add New -> Project** e importa el repositorio.
3. Si el repositorio contiene varias carpetas, define **Root Directory** como `proyecto/sistema-caja-divisas` (o la ruta correspondiente).
4. En **Environment Variables**, agrega:
   - `SUPABASE_URL` = URL de tu proyecto Supabase
   - `SUPABASE_KEY` = Clave `anon` pública de Supabase
5. Haz clic en **Deploy**. Vercel detectará Nuxt automáticamente y compilará el servidor Nitro y el frontend sin configuración adicional.

---

## Estructura del Proyecto

```text
sistema-caja-divisas/
├── supabase/
│   └── schema.sql                       # Tablas 3FN, vista vw_account_summary, RPCs sp_* y RLS
├── app/
│   ├── assets/css/main.css              # Estilos Tailwind Mobile-First
│   ├── components/                      # BanknoteInputList, CurrencyCalculator, CustomerQuickSelect, StatusBadge
│   ├── composables/useFormatters.ts     # Formateo USD, Bs.D, tasas y fechas
│   ├── layouts/default.vue              # Navegación responsive con barra inferior móvil
│   ├── pages/
│   │   ├── login.vue                    # Autenticación Supabase Auth
│   │   ├── confirm.vue                  # Callback de sesión
│   │   ├── index.vue                    # Dashboard + desglose + calculadora EUR/USDT
│   │   ├── sales/new.vue                # Registro rápido de ventas (USD, Bs.D, Mixto)
│   │   ├── banknotes/index.vue          # Buscador instantáneo anti-falsificación y cambio de estado
│   │   ├── usd-purchase/new.vue         # Compra de USD con Bs.D del banco + carga de seriales
│   │   └── customers/index.vue          # Directorio de clientes con historial de billetes
│   └── types/database.ts                # Interfaces TypeScript estrictas y DTOs
├── server/
│   ├── utils/
│   │   ├── supabase.ts                  # Cliente autenticado de servidor + mapeo de errores PostgreSQL
│   │   └── validation.ts                # Esquemas Zod
│   └── api/
│       ├── dashboard.get.ts
│       ├── sales.post.ts
│       ├── usd-purchases.post.ts
│       ├── exchange-rates.post.ts
│       ├── banknotes/search.get.ts
│       ├── banknotes/[id]/status.patch.ts
│       └── customers/
│           ├── index.get.ts
│           └── index.post.ts
├── .env.example
├── nuxt.config.ts
├── tailwind.config.ts
└── package.json
```
