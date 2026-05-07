<template>
  <div class="container">
    <h1>CSV Data Visualizer</h1>
    
    <div class="tabs">
      <button 
        :class="['tab', { active: activeTab === 'visualize' }]" 
        @click="activeTab = 'visualize'"
      >
        Visualize
      </button>
      <button 
        :class="['tab', { active: activeTab === 'merge' }]" 
        @click="activeTab = 'merge'"
      >
        Merge Files
      </button>
    </div>
    
    <div v-if="activeTab === 'visualize'" class="tab-content">
      <div class="upload-section">
        <input 
          type="file" 
          accept=".csv" 
          @change="handleVisualizeFileSelect" 
          id="viz-file"
        />
        <button @click="visualizeFile" :disabled="!vizFile || loading">
          {{ loading ? 'Processing...' : 'Visualize' }}
        </button>
      </div>
      
      <div v-if="error" class="error">{{ error }}</div>
      
      <div v-if="chartData" class="chart-section">
        <div class="controls">
          <label>
            Technique:
            <select v-model="selectedTechnique" @change="updateChart">
              <option v-for="(tech, idx) in techniques" :key="idx" :value="idx">
                {{ tech }}
              </option>
            </select>
          </label>
          <label>
            Row:
            <select v-model="selectedRow" @change="updateRow">
              <option v-for="(_, idx) in rowCount" :key="idx" :value="idx">
                {{ idx + 1 }}
              </option>
            </select>
          </label>
        </div>
        <div ref="chartDiv" class="chart"></div>
      </div>
    </div>
    
    <div v-if="activeTab === 'merge'" class="tab-content">
      <div class="upload-section">
        <div class="file-inputs">
          <div>
            <label>File 1:</label>
            <input type="file" accept=".csv" @change="(e) => mergeFile1 = e.target.files[0]" />
          </div>
          <div>
            <label>File 2:</label>
            <input type="file" accept=".csv" @change="(e) => mergeFile2 = e.target.files[0]" />
          </div>
        </div>
        <button @click="mergeFiles" :disabled="!mergeFile1 || !mergeFile2 || loading">
          {{ loading ? 'Processing...' : 'Merge Files' }}
        </button>
      </div>
      
      <div v-if="mergeError" class="error">{{ mergeError }}</div>
      
      <div v-if="mergedFile" class="success">
        Files merged successfully!
        <a :href="`http://localhost:3001/api/download/${mergedFile}`" download>
          Download Merged File
        </a>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted, nextTick } from 'vue'; //where

const activeTab = ref('visualize');
const vizFile = ref(null);
const mergeFile1 = ref(null);
const mergeFile2 = ref(null);
const loading = ref(false);
const error = ref('');
const mergeError = ref('');
const chartData = ref(null);
const mergedFile = ref('');
const selectedTechnique = ref(0);
const selectedRow = ref(0);
const chartDiv = ref(null);

let plotlyLoaded = false;

const techniques = ref([]);
const rowCount = ref(0);

onMounted(async () => {
  if (typeof window !== 'undefined') {
    const script = document.createElement('script');
    script.src = 'https://cdn.plot.ly/plotly-2.12.0.min.js';
    script.onload = () => {
      plotlyLoaded = true;
    };
    document.head.appendChild(script);
  }
});

function handleVisualizeFileSelect(e) {
  vizFile.value = e.target.files[0];
  chartData.value = null;
  error.value = '';
}

async function visualizeFile() {
  if (!vizFile.value) return;
  
  loading.value = true;
  error.value = '';
  chartData.value = null;
  
  try {
    const formData = new FormData();
    formData.append('file', vizFile.value);
    
    const response = await fetch('http://localhost:3001/api/visualize', {
      method: 'POST',
      body: formData
    });
    
    const result = await response.json();
    
    if (!response.ok) {
      throw new Error(result.error || 'Failed to process file');
    }
    
    chartData.value = result.curves;
    techniques.value = result.techniques || [];
    rowCount.value = result.rowCount;
    
    await nextTick();
    renderChart();
  } catch (err) {
    error.value = err.message;
  } finally {
    loading.value = false;
  }
}

function updateChart() {
  renderChart();
}

function updateRow() {
  renderChart();
}

function renderChart() {
  if (!chartData.value || !plotlyLoaded || !chartDiv.value) return;
  
  const xData = chartData.value.xData[selectedRow.value] || [];
  const yData = chartData.value.yData[selectedRow.value] || [];
  
  const trace = {
    x: xData,
    y: yData,
    type: 'scatter',
    mode: 'lines',
    line: { color: '#1f77b4', width: 2 }
  };
  
  const layout = {
    title: `${chartData.value.technique} - Row ${selectedRow.value + 1}`,
    xaxis: { title: chartData.value.xLabel },
    yaxis: { title: chartData.value.yLabel },
    width: 800,
    height: 500
  };
  
  Plotly.newPlot(chartDiv.value, [trace], layout);
}

async function mergeFiles() {
  if (!mergeFile1.value || !mergeFile2.value) return;
  
  loading.value = true;
  mergeError.value = '';
  mergedFile.value = '';
  
  try {
    const formData = new FormData();
    formData.append('files', mergeFile1.value);
    formData.append('files', mergeFile2.value);
    
    const response = await fetch('http://localhost:3001/api/merge', {
      method: 'POST',
      body: formData
    });
    
    const result = await response.json();
    
    if (!response.ok) {
      throw new Error(result.error || 'Failed to merge files');
    }
    
    mergedFile.value = result.mergedFile;
  } catch (err) {
    mergeError.value = err.message;
  } finally {
    loading.value = false;
  }
}
</script>

<style>
* {
  box-sizing: border-box;
  margin: 0;
  padding: 0;
}

body {
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
  background: #f5f5f5;
  color: #333;
  line-height: 1.6;
}

.container {
  max-width: 1200px;
  margin: 0 auto;
  padding: 20px;
}

h1 {
  text-align: center;
  margin-bottom: 20px;
  color: #2c3e50;
}

.tabs {
  display: flex;
  justify-content: center;
  gap: 10px;
  margin-bottom: 20px;
}

.tab {
  padding: 12px 24px;
  border: none;
  background: #e0e0e0;
  cursor: pointer;
  font-size: 16px;
  border-radius: 4px;
  transition: background 0.2s;
}

.tab:hover {
  background: #d0d0d0;
}

.tab.active {
  background: #3498db;
  color: white;
}

.tab-content {
  background: white;
  padding: 24px;
  border-radius: 8px;
  box-shadow: 0 2px 4px rgba(0,0,0,0.1);
}

.upload-section {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 16px;
  margin-bottom: 24px;
}

.upload-section input[type="file"] {
  padding: 10px;
  border: 2px dashed #ccc;
  border-radius: 4px;
}

.upload-section button {
  padding: 12px 24px;
  background: #27ae60;
  color: white;
  border: none;
  border-radius: 4px;
  cursor: pointer;
  font-size: 16px;
  transition: background 0.2s;
}

.upload-section button:hover:not(:disabled) {
  background: #219a52;
}

.upload-section button:disabled {
  background: #95a5a6;
  cursor: not-allowed;
}

.file-inputs {
  display: flex;
  gap: 20px;
}

.file-inputs > div {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.error {
  background: #fee;
  color: #c00;
  padding: 12px;
  border-radius: 4px;
  margin-bottom: 16px;
}

.success {
  background: #efe;
  color: #060;
  padding: 12px;
  border-radius: 4px;
  text-align: center;
}

.success a {
  display: inline-block;
  margin-left: 12px;
  color: #3498db;
}

.chart-section {
  margin-top: 24px;
}

.controls {
  display: flex;
  gap: 20px;
  margin-bottom: 16px;
}

.controls label {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.controls select {
  padding: 8px;
  border: 1px solid #ccc;
  border-radius: 4px;
  font-size: 14px;
}

.chart {
  width: 100%;
  display: flex;
  justify-content: center;
}
</style>