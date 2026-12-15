# Scanner Tickets y Vales — piloto

Tres tipos independientes: ARY Vales, Vales prepagados y Flotillas. Cada documento es Ticket o Vale. Se conserva el original y se genera una imagen PNG por página PDF. No se modifica Polaris.

## Servidor Windows / Node
- Backend existente: instalar dependencias con npm ci, ejecutar con el puerto que usa el portal (4000 en Sistema-Ary-).
- Instalar Poppler (pdftoppm.exe) y Tesseract OCR con idioma español. Configurar sus rutas absolutas si no están en PATH.
- En el .env del backend: ARY_SCANNER_ROOT=C:/SistemaARY/Scanner (fuera de cualquier carpeta pública, con permisos exclusivos de la cuenta del servicio); ARY_PDFTOPPM=C:/ruta/pdftoppm.exe; ARY_TESSERACT=C:/ruta/tesseract.exe; ARY_OCR_LANG=spa. JWT_SECRET debe ser el secreto real del portal, no el valor por defecto.
- Configurar POLARIS_CONNECTION_STRING con una cuenta de solo lectura y POLARIS_TICKET_QUERY con una consulta parametrizada administrada por ARY. Usa @folio y @estacion, devuelve exactamente una fila con alias folio, estacion, cliente, fecha (ISO yyyy-mm-dd) e importe. La estación devuelta debe ser el mismo identificador introducido. No se inventó el esquema de Polaris: sin consulta configurada los documentos quedan Pendientes. No guardar credenciales en Git.
- El permiso Scanner Tickets y Vales da acceso a todos los documentos del módulo (no hay permisos por estación todavía). Asignar únicamente al personal autorizado desde el portal. Administradores tienen acceso. Usar HTTPS, restringir acceso a red interna y respaldar ARY_SCANNER_ROOT completo.
- Ejecutar una sola instancia del backend para este almacenamiento de archivos. Máximo 25 MB por archivo y 50 páginas PDF. La clasificación de folios es OCR heurístico, se puede corregir en bitácora. Un PDF multipágina se separa por página, no por ticket dentro de una misma página. No hay control TWAIN directo: escanear con IJ Scan Utility a 300 dpi y seleccionar los archivos en la pantalla.
- Los vales se relacionan por tipo, estación, fecha y folio de ticket. Si el vale trae otro folio, editar el registro con el folio de ticket correspondiente. No se valida la existencia del vale en su sistema de origen; Validado significa únicamente coincidencia del ticket en Polaris.
- Prueba antes de producción: autorización usuario sin permiso, escaneo PNG/JPG, PDF multipágina, duplicado, edición y cambio de carpeta, descarga original, coincidencia única y no encontrada en Polaris.
