export const SCHEMA_TABLES = [
  {
    id: 'query_history',
    name: 'query_history',
    rows: '4,820 rows',
    columns: [
      { name: 'id', type: 'int4', isPk: true, isNullable: false },
      { name: 'user_id', type: 'int4', isFk: true, fkRef: 'users.id', isNullable: false },
      { name: 'connection_id', type: 'int4', isFk: true, fkRef: 'database_connections.id', isNullable: true },
      { name: 'prompt', type: 'text', isNullable: false },
      { name: 'generated_sql', type: 'text', isNullable: false },
      { name: 'execution_time_ms', type: 'int4', isNullable: true },
      { name: 'row_count', type: 'int4', isNullable: true },
      { name: 'is_favorite', type: 'bool', isNullable: true },
      { name: 'created_at', type: 'timestamptz', isNullable: true }
    ],
    defaultPos: { x: 30, y: 30 }
  },
  {
    id: 'database_connections',
    name: 'database_connections',
    rows: '8 rows',
    columns: [
      { name: 'id', type: 'int4', isPk: true, isNullable: false },
      { name: 'user_id', type: 'int4', isFk: true, fkRef: 'users.id', isNullable: false },
      { name: 'name', type: 'varchar', isNullable: false },
      { name: 'type', type: 'varchar', isNullable: false },
      { name: 'host', type: 'varchar', isNullable: true },
      { name: 'port', type: 'varchar', isNullable: true },
      { name: 'database_name', type: 'varchar', isNullable: false },
      { name: 'username', type: 'varchar', isNullable: true },
      { name: 'password', type: 'text', isNullable: true },
      { name: 'ssl', type: 'bool', isNullable: true },
      { name: 'pooling', type: 'bool', isNullable: true },
      { name: 'created_at', type: 'timestamptz', isNullable: true },
      { name: 'updated_at', type: 'timestamptz', isNullable: true }
    ],
    defaultPos: { x: 360, y: 30 }
  },
  {
    id: 'users',
    name: 'users',
    rows: '1,420 rows',
    columns: [
      { name: 'id', type: 'int4', isPk: true, isNullable: false },
      { name: 'google_id', type: 'varchar', isUnique: true, isNullable: true },
      { name: 'email', type: 'varchar', isUnique: true, isNullable: false },
      { name: 'name', type: 'varchar', isNullable: true },
      { name: 'picture', type: 'text', isNullable: true },
      { name: 'created_at', type: 'timestamptz', isNullable: true },
      { name: 'updated_at', type: 'timestamptz', isNullable: true }
    ],
    defaultPos: { x: 710, y: 110 }
  },
  {
    id: 'orders',
    name: 'orders',
    rows: '14,200 rows',
    columns: [
      { name: 'id', type: 'int4', isPk: true, isNullable: false },
      { name: 'customer_id', type: 'int4', isFk: true, fkRef: 'customers.id', isNullable: false },
      { name: 'total_amount', type: 'numeric', isNullable: false },
      { name: 'order_date', type: 'timestamptz', isNullable: true },
      { name: 'status', type: 'varchar', isNullable: true }
    ],
    defaultPos: { x: 30, y: 390 }
  },
  {
    id: 'customers',
    name: 'customers',
    rows: '6,800 rows',
    columns: [
      { name: 'id', type: 'int4', isPk: true, isNullable: false },
      { name: 'company', type: 'varchar', isNullable: false },
      { name: 'email', type: 'varchar', isUnique: true, isNullable: true },
      { name: 'country', type: 'varchar', isNullable: false },
      { name: 'status', type: 'varchar', isNullable: true },
      { name: 'annual_contract_value', type: 'numeric', isNullable: true },
      { name: 'created_at', type: 'timestamptz', isNullable: true }
    ],
    defaultPos: { x: 360, y: 460 }
  },
  {
    id: 'sales',
    name: 'sales',
    rows: '28,450 rows',
    columns: [
      { name: 'id', type: 'int4', isPk: true, isNullable: false },
      { name: 'employee_id', type: 'int4', isFk: true, fkRef: 'employees.id', isNullable: true },
      { name: 'customer_id', type: 'int4', isFk: true, fkRef: 'customers.id', isNullable: true },
      { name: 'amount', type: 'numeric', isNullable: false },
      { name: 'region', type: 'varchar', isNullable: false },
      { name: 'created_at', type: 'timestamptz', isNullable: true }
    ],
    defaultPos: { x: 30, y: 610 }
  },
  {
    id: 'employees',
    name: 'employees',
    rows: '1,240 rows',
    columns: [
      { name: 'id', type: 'int4', isPk: true, isNullable: false },
      { name: 'name', type: 'varchar', isNullable: false },
      { name: 'department', type: 'varchar', isFk: true, fkRef: 'departments.department_name', isNullable: true },
      { name: 'salary', type: 'numeric', isNullable: false },
      { name: 'hire_date', type: 'date', isNullable: false },
      { name: 'years_experience', type: 'numeric', isNullable: true },
      { name: 'location', type: 'varchar', isNullable: true }
    ],
    defaultPos: { x: 360, y: 770 }
  },
  {
    id: 'departments',
    name: 'departments',
    rows: '12 rows',
    columns: [
      { name: 'id', type: 'int4', isPk: true, isNullable: false },
      { name: 'department_name', type: 'varchar', isUnique: true, isNullable: false },
      { name: 'budget', type: 'int8', isNullable: false },
      { name: 'head_id', type: 'int4', isNullable: true }
    ],
    defaultPos: { x: 710, y: 770 }
  },
  {
    id: 'support_tickets',
    name: 'support_tickets',
    rows: '3,120 rows',
    columns: [
      { name: 'id', type: 'int4', isPk: true, isNullable: false },
      { name: 'customer_id', type: 'int4', isFk: true, fkRef: 'customers.id', isNullable: false },
      { name: 'priority', type: 'varchar', isNullable: true },
      { name: 'status', type: 'varchar', isNullable: true },
      { name: 'resolution_time_hrs', type: 'numeric', isNullable: true },
      { name: 'created_at', type: 'timestamptz', isNullable: true }
    ],
    defaultPos: { x: 30, y: 880 }
  }
];

export const SCHEMA_RELATIONSHIPS = [
  { id: 'rel-1', fromTable: 'query_history', fromCol: 'user_id', toTable: 'users', toCol: 'id' },
  { id: 'rel-2', fromTable: 'query_history', fromCol: 'connection_id', toTable: 'database_connections', toCol: 'id' },
  { id: 'rel-3', fromTable: 'database_connections', fromCol: 'user_id', toTable: 'users', toCol: 'id' },
  { id: 'rel-4', fromTable: 'orders', fromCol: 'customer_id', toTable: 'customers', toCol: 'id' },
  { id: 'rel-5', fromTable: 'sales', fromCol: 'customer_id', toTable: 'customers', toCol: 'id' },
  { id: 'rel-6', fromTable: 'sales', fromCol: 'employee_id', toTable: 'employees', toCol: 'id' },
  { id: 'rel-7', fromTable: 'support_tickets', fromCol: 'customer_id', toTable: 'customers', toCol: 'id' },
  { id: 'rel-8', fromTable: 'employees', fromCol: 'department', toTable: 'departments', toCol: 'department_name' }
];

export const CARD_WIDTH = 250;
export const HEADER_HEIGHT = 44;
export const ROW_HEIGHT = 27;

export function transformMcpTables(rawTables) {
  if (!Array.isArray(rawTables) || rawTables.length === 0) return null;

  // Build mapping of table names
  const allTableNames = rawTables.map((t) => t.table_name || t.name || t.id || '');

  return rawTables.map((tbl, index) => {
    const tableName = tbl.table_name || tbl.name || tbl.id || `table_${index + 1}`;

    const fks = Array.isArray(tbl.foreign_keys) ? tbl.foreign_keys : [];
    const fkLookup = {};
    fks.forEach((fk) => {
      const fromCols = fk.constrained_columns || [];
      const toTable = fk.referred_table;
      const toCols = fk.referred_columns || [];
      fromCols.forEach((fc, idx) => {
        fkLookup[fc] = `${toTable}.${toCols[idx] || 'id'}`;
      });
    });

    const pks = new Set(
      Array.isArray(tbl.primary_keys)
        ? tbl.primary_keys
        : (tbl.primary_key
            ? (Array.isArray(tbl.primary_key) ? tbl.primary_key : [tbl.primary_key])
            : [])
    );

    const rawCols = Array.isArray(tbl.columns) ? tbl.columns : [];

    // Infer foreign keys if not explicit in DDL
    rawCols.forEach((c) => {
      const colName = typeof c === 'string' ? c : (c.name || '');
      if (!fkLookup[colName] && colName.endsWith('_id') && colName !== 'id') {
        const prefix = colName.replace(/_id$/, '');
        const matchedTbl = allTableNames.find(
          (tn) =>
            tn !== tableName &&
            (tn.toLowerCase() === prefix.toLowerCase() ||
              tn.toLowerCase() === `${prefix.toLowerCase()}s` ||
              tn.toLowerCase() === `${prefix.toLowerCase()}es` ||
              tn.toLowerCase().endsWith(prefix.toLowerCase()))
        );
        if (matchedTbl) {
          fkLookup[colName] = `${matchedTbl}.${colName}`;
        }
      }
    });

    const visualColumns = rawCols.map((c) => {
      const colName = typeof c === 'string' ? c : (c.name || 'column');
      const isPk = Boolean(c.primary_key || c.isPk || pks.has(colName));
      const isFk = Boolean(c.isFk || fkLookup[colName]);
      const fkRef = c.fkRef || fkLookup[colName] || null;
      return {
        name: colName,
        type: (c.type || 'varchar').toLowerCase(),
        isPk,
        isFk,
        fkRef,
        isNullable: c.nullable !== false && !c.isPk,
        isUnique: Boolean(c.unique || c.isUnique),
      };
    });

    const rowCount = tbl.table_stats?.row_count;
    const rowsStr = rowCount !== null && rowCount !== undefined
      ? `${Number(rowCount).toLocaleString()} rows`
      : `${visualColumns.length} columns`;

    return {
      id: tableName,
      name: tableName,
      rows: rowsStr,
      columns: visualColumns,
    };
  });
}

export function transformMcpRelationships(rawRels, parsedTables = []) {
  const rels = [];
  const relSet = new Set();

  if (Array.isArray(rawRels)) {
    rawRels.forEach((rel, index) => {
      const fromTable = rel.source_table || rel.from_table || rel.table || '';
      const toTable = rel.target_table || rel.to_table || rel.referred_table || '';
      const fromCols = rel.from_columns || rel.constrained_columns || [];
      const toCols = rel.to_columns || rel.referred_columns || [];

      if (fromTable && toTable) {
        const fromCol = fromCols[0] || 'id';
        const toCol = toCols[0] || 'id';
        const key = `${fromTable}:${fromCol}->${toTable}:${toCol}`;
        if (!relSet.has(key)) {
          relSet.add(key);
          rels.push({
            id: `rel-live-${index + 1}`,
            fromTable,
            fromCol,
            toTable,
            toCol,
          });
        }
      }
    });
  }

  // Also extract relationships directly from parsedTables (handles explicit FKs and inferred FKs)
  if (Array.isArray(parsedTables)) {
    parsedTables.forEach((tbl) => {
      (tbl.columns || []).forEach((col) => {
        if (col.isFk && col.fkRef) {
          const [targetTbl, targetCol] = col.fkRef.split('.');
          if (targetTbl) {
            const key = `${tbl.name}:${col.name}->${targetTbl}:${targetCol || 'id'}`;
            if (!relSet.has(key)) {
              relSet.add(key);
              rels.push({
                id: `rel-fk-${rels.length + 1}`,
                fromTable: tbl.name,
                fromCol: col.name,
                toTable: targetTbl,
                toCol: targetCol || 'id',
              });
            }
          }
        }
      });
    });
  }

  return rels;
}

/**
 * Calculates a clean 3-column waterfall layout where cards never overlap.
 */
export function calculateTablePositions(tables) {
  const layout = {};
  if (!Array.isArray(tables) || tables.length === 0) return layout;

  const COLUMNS = 3;
  const HORIZONTAL_SPACING = 350;
  const START_X = 30;
  const START_Y = 30;
  const colBottoms = [START_Y, START_Y, START_Y];

  tables.forEach((tbl) => {
    let targetCol = 0;
    for (let c = 1; c < COLUMNS; c++) {
      if (colBottoms[c] < colBottoms[targetCol]) {
        targetCol = c;
      }
    }

    const x = START_X + targetCol * HORIZONTAL_SPACING;
    const y = colBottoms[targetCol];
    layout[tbl.id] = { x, y };

    const colCount = tbl.columns?.length || 4;
    const cardHeight = HEADER_HEIGHT + colCount * ROW_HEIGHT + 36;
    colBottoms[targetCol] += cardHeight;
  });

  return layout;
}
