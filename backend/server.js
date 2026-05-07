import express from 'express';
import cors from 'cors';
import multer from 'multer';
import Papa from 'papaparse';
import fs from 'fs';
import path from 'path';

const app = express();
const upload = multer({ dest: 'uploads/' });

app.use(cors());
app.use(express.json());

function validateCSvFormat(header, hasDataSection) {
  const requiredFields = [
    '# === FILE METADATA ===',
    'Header size',
    'Header version',
    '# === ACQUISITION CONTEXT ===',
    'Num sensors',
    'Sensor',
    '# === DATA SCHEMA ===',
    'Num techniques',
    'Technique',
    'Data length'
  ];
  
  for (const field of requiredFields) {
    if (!header.includes(field)) {
      return { valid: false, error: `Missing required field: ${field}` };
    }
  }
  
  if (!hasDataSection) {
    return { valid: false, error: 'Missing required field: # === DATA ===' };
  }
  return { valid: true };
}

function parseCSvFile(filePath) {
  const content = fs.readFileSync(filePath, 'utf-8');
  const lines = content.split('\n');
  
  const headerSection = [];
  let dataStartIdx = -1;
  let hasDataSection = false;
  
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].startsWith('# === DATA ===')) {
      dataStartIdx = i + 1;
      hasDataSection = true;
      continue;
    }
    if (dataStartIdx === -1 && lines[i].trim()) {
      headerSection.push(lines[i]);
    }
  }
  
  const metadata = {};
  let currentSection = '';
  
  for (const line of headerSection) {
    if (line.startsWith('# === ') && line.endsWith(' ===')) {
      currentSection = line.replace('# === ', '').replace(' ===', '').trim();
      continue;
    }
    if (line.includes(',')) {
      const [key, ...valueParts] = line.split(',');
      const value = valueParts.join(',').trim();
      if (currentSection && key.trim()) {
        if (!metadata[currentSection]) metadata[currentSection] = {};
        metadata[currentSection][key.trim()] = value;
      }
    }
  }
  
  const validation = validateCSvFormat(headerSection.join('\n'), hasDataSection);
  if (!validation.valid) {
    throw new Error(validation.error);
  }
  
  const dataColumnNames = lines[dataStartIdx]?.split(',').map(c => c.trim()) || [];
  console.log('Data column names:', dataColumnNames.slice(0, 15));
  
  const parsedData = [];
  for (let i = dataStartIdx + 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    
    const values = line.split(',');
    const row = {};
    dataColumnNames.forEach((name, idx) => {
      let val = values[idx]?.trim() || '';
      if (val === '' || val.toLowerCase() === 'nan') {
        row[name] = null;
      } else {
        const num = parseFloat(val);
        row[name] = isNaN(num) ? val : num;
      }
    });
    parsedData.push(row);
  }
  
  return { metadata, data: parsedData, columnNames: dataColumnNames };
}

function extractCurveData(data, columnNames, techIndex = 0) {
  const xCols = columnNames.filter(c => c.startsWith('X'));
  const yData = [];
  const xData = [];
  
  const techsRaw = data.metadata['DATA SCHEMA']?.['Technique'] || '';
  const techs = techsRaw.split('|').map(t => t.split(';')).flat().filter(t => t);
  
  const technique = techs[techIndex] || techs[0] || '';
  const xLabels = (data.metadata['DATA SCHEMA']?.['X-Label'] || '').split('|');
  const yLabels = (data.metadata['DATA SCHEMA']?.['Y-Label'] || '').split('|');
  const dataLengths = (data.metadata['DATA SCHEMA']?.['Data length'] || '').split('|');
  
  const xLabel = xLabels[techIndex] || 'X';
  const yLabel = yLabels[techIndex] || 'Y';
  
  const dataLengthStr = dataLengths[techIndex] || String(xCols.length);
  const length = parseInt(String(dataLengthStr).replace('[', '').replace(']', ''));
  
  for (const row of data.data) {
    const rowCurves = [];
    const rowX = [];
    
    for (let i = 0; i < length; i++) {
      const xKey = `X${i + 1}`;
      const val = row[xKey];
      
      if (val !== undefined && val !== null && val !== '') {
        rowX.push(i);
        rowCurves.push(Number(val));
      }
    }
    
    if (rowCurves.length > 0) {
      xData.push(rowX);
      yData.push(rowCurves);
    }
  }
  
  return {
    xData,
    yData,
    xLabel,
    yLabel,
    technique,
    dataLength: length,
    numRows: data.data.length
  };
}

function validateMergeCompatibility(file1, file2) {
  const schema1 = file1.metadata['DATA SCHEMA'];
  const schema2 = file2.metadata['DATA SCHEMA'];
  
  if (schema1?.Technique !== schema2?.Technique) {
    return { valid: false, error: 'Techniques do not match' };
  }
  if (schema1?.['Num techniques'] !== schema2?.['Num techniques']) {
    return { valid: false, error: 'Number of techniques does not match' };
  }
  if (schema1?.['Excitation source'] !== schema2?.['Excitation source']) {
    return { valid: false, error: 'Excitation sources do not match' };
  }
  
  return { valid: true };
}

function mergeCSvFiles(file1, file2) {
  const validation = validateMergeCompatibility(file1, file2);
  if (!validation.valid) {
    throw new Error(validation.error);
  }
  
  const mergedData = [...file1.data, ...file2.data];
  
  const newMetadata = { ...file1.metadata };
  newMetadata['SAMPLE INFO'] = {
    ...newMetadata['SAMPLE INFO'],
    'Sample pixels number': (parseInt(newMetadata['SAMPLE INFO']?.['Sample pixels number'] || 0) + 
                           parseInt(file2.metadata['SAMPLE INFO']?.['Sample pixels number'] || 0)).toString()
  };
  
  return {
    metadata: newMetadata,
    data: mergedData,
    columnNames: file1.columnNames
  };
}

function convertToCsv(metadata, data, columnNames) {
  let output = '';
  
  for (const [section, fields] of Object.entries(metadata)) {
    output += `# === ${section} ===\n`;
    for (const [key, value] of Object.entries(fields)) {
      output += `${key},${value}\n`;
    }
  }
  
  output += '# === DATA ===\n';
  output += columnNames.join(',') + '\n';
  
  for (const row of data) {
    const values = columnNames.map(col => {
      const val = row[col];
      return val === null || val === undefined ? '' : val;
    });
    output += values.join(',') + '\n';
  }
  
  return output;
}

app.post('/api/parse', upload.single('file'), (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No file uploaded' });
    }
    
    const parsed = parseCSvFile(req.file.path);
    
    res.json({
      success: true,
      metadata: parsed.metadata,
      columnNames: parsed.columnNames,
      rowCount: parsed.data.length
    });
  } catch (error) {
    res.status(400).json({ error: error.message });
  } finally {
    if (req.file?.path && fs.existsSync(req.file.path)) {
      fs.unlinkSync(req.file.path);
    }
  }
});

app.post('/api/visualize', upload.single('file'), (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No file uploaded' });
    }
    
    const parsed = parseCSvFile(req.file.path);
    console.log('Parsed columnNames:', parsed.columnNames.slice(0, 20));
    console.log('Parsed data rows:', parsed.data.length);
    console.log('First row sample:', parsed.data[0] ? Object.keys(parsed.data[0]).slice(0, 10) : 'none');
    
    const techIndex = parseInt(req.body.techniqueIndex) || 0;
    const curveData = extractCurveData(parsed, parsed.columnNames, techIndex);
    console.log('CurveData xData:', curveData.xData.length, 'yData:', curveData.yData.length);
    console.log('First yData sample:', curveData.yData[0]?.slice(0, 5));
    
    const techsRaw = parsed.metadata['DATA SCHEMA']?.['Technique'] || '';
    console.log('METADATA keys:', Object.keys(parsed.metadata));
    console.log('DATA SCHEMA:', parsed.metadata['DATA SCHEMA']);
    console.log('Techs raw:', techsRaw);
    const techniques = techsRaw.split('|').map(t => t.split(';')).flat().filter(t => t);
    console.log('Techniques:', techniques);
    
    res.json({
      success: true,
      metadata: parsed.metadata,
      curves: curveData,
      rowCount: parsed.data.length,
      techniques
    });
  } catch (error) {
    res.status(400).json({ error: error.message });
  } finally {
    if (req.file?.path && fs.existsSync(req.file.path)) {
      fs.unlinkSync(req.file.path);
    }
  }
});

app.post('/api/merge', upload.array('files', 2), (req, res) => {
  try {
    if (!req.files || req.files.length !== 2) {
      return res.status(400).json({ error: 'Exactly 2 files required for merge' });
    }
    
    const file1 = parseCSvFile(req.files[0].path);
    const file2 = parseCSvFile(req.files[1].path);
    
    const merged = mergeCSvFiles(file1, file2);
    
    const csvOutput = convertToCsv(merged.metadata, merged.data, merged.columnNames);
    
    const outputPath = 'uploads/merged_' + Date.now() + '.csv';
    fs.writeFileSync(outputPath, csvOutput);
    
    res.json({
      success: true,
      mergedFile: outputPath,
      rowCount: merged.data.length
    });
  } catch (error) {
    res.status(400).json({ error: error.message });
  } finally {
    for (const file of req.files || []) {
      if (file.path && fs.existsSync(file.path)) {
        fs.unlinkSync(file.path);
      }
    }
  }
});

app.get('/api/download/:filename', (req, res) => {
  const filePath = path.join('uploads', req.params.filename);
  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'File not found' });
  }
  res.download(filePath);
});

const PORT = process.env.PORT || 3001;
app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});