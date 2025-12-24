// components/WayleaveList.tsx
import React, { useState, useEffect } from 'react';
import {
  Container,
  Paper,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TablePagination,
  TextField,
  Select,
  MenuItem,
  FormControl,
  InputLabel,
  Button,
  Chip,
  IconButton,
  Tooltip,
  Box,
  LinearProgress
} from '@mui/material';
import { Add, Search, FilterList, Download, Visibility } from '@mui/icons-material';
import { useNavigate } from 'react-router-dom';
import { toast } from 'react-toastify';
import api from '../services/api';

interface Wayleave {
  id: number;
  wayleave_number: string;
  status: string;
  to_edd_date: string;
  to_mow_date?: string;
  received_from_mow_date?: string;
  sent_to_ae_date?: string;
  usp_number?: string;
  rcc_number?: string;
  msp_number?: string;
  current_duration_days: number;
  created_by_name: string;
  updated_by_name: string;
  updated_at: string;
}

const statusColors: Record<string, string> = {
  'pending with EDD': '#ff9800',
  'sent to m.o.w': '#2196f3',
  'received from m.o.w': '#4caf50',
  'sent to Area Engineer': '#9c27b0',
  'completed': '#607d8b',
  'on hold': '#f44336'
};

const WayleaveList: React.FC = () => {
  const navigate = useNavigate();
  const [wayleaves, setWayleaves] = useState<Wayleave[]>([]);
  const [loading, setLoading] = useState(true);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(10);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [exporting, setExporting] = useState(false);
  
  const fetchWayleaves = async () => {
    try {
      setLoading(true);
      const params = {
        page: page + 1,
        limit: rowsPerPage,
        search: search || undefined,
        status: statusFilter || undefined
      };
      
      const response = await api.get('/wayleaves', { params });
      setWayleaves(response.data.data);
      setTotal(response.data.total);
    } catch (error) {
      toast.error('Failed to fetch wayleaves');
    } finally {
      setLoading(false);
    }
  };
  
  useEffect(() => {
    fetchWayleaves();
  }, [page, rowsPerPage, statusFilter]);
  
  const handleSearch = () => {
    setPage(0);
    fetchWayleaves();
  };
  
  const handleExport = async () => {
    try {
      setExporting(true);
      const response = await api.get('/wayleaves/export', {
        responseType: 'blob'
      });
      
      const url = window.URL.createObjectURL(new Blob([response.data]));
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `wayleaves_${new Date().toISOString()}.xlsx`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      
      toast.success('Export completed successfully');
    } catch (error) {
      toast.error('Failed to export data');
    } finally {
      setExporting(false);
    }
  };
  
  const handleStatusColor = (status: string) => {
    return statusColors[status] || '#757575';
  };
  
  return (
    <Container maxWidth="xl" sx={{ mt: 4, mb: 4 }}>
      <Paper sx={{ p: 3, mb: 3 }}>
        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 3 }}>
          <Box sx={{ display: 'flex', gap: 2, alignItems: 'center' }}>
            <TextField
              label="Search"
              variant="outlined"
              size="small"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyPress={(e) => e.key === 'Enter' && handleSearch()}
              InputProps={{
                endAdornment: (
                  <IconButton onClick={handleSearch}>
                    <Search />
                  </IconButton>
                )
              }}
            />
            
            <FormControl size="small" sx={{ minWidth: 200 }}>
              <InputLabel>Status</InputLabel>
              <Select
                value={statusFilter}
                label="Status"
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <MenuItem value="">All Status</MenuItem>
                <MenuItem value="pending with EDD">Pending with EDD</MenuItem>
                <MenuItem value="sent to m.o.w">Sent to M.O.W</MenuItem>
                <MenuItem value="received from m.o.w">Received from M.O.W</MenuItem>
                <MenuItem value="sent to Area Engineer">Sent to Area Engineer</MenuItem>
              </Select>
            </FormControl>
            
            <Button
              variant="outlined"
              startIcon={<FilterList />}
              onClick={() => {
                // Advanced filter dialog
              }}
            >
              More Filters
            </Button>
          </Box>
          
          <Box sx={{ display: 'flex', gap: 1 }}>
            <Button
              variant="outlined"
              startIcon={<Download />}
              onClick={handleExport}
              disabled={exporting}
            >
              {exporting ? 'Exporting...' : 'Export'}
            </Button>
            
            <Button
              variant="contained"
              startIcon={<Add />}
              onClick={() => navigate('/wayleaves/new')}
            >
              New Wayleave
            </Button>
          </Box>
        </Box>
        
        {loading && <LinearProgress />}
        
        <TableContainer>
          <Table>
            <TableHead>
              <TableRow>
                <TableCell>Wayleave No.</TableCell>
                <TableCell>Status</TableCell>
                <TableCell>EDD Date</TableCell>
                <TableCell>Duration (Days)</TableCell>
                <TableCell>USP</TableCell>
                <TableCell>RCC</TableCell>
                <TableCell>MSP</TableCell>
                <TableCell>Last Updated</TableCell>
                <TableCell>Updated By</TableCell>
                <TableCell>Actions</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {wayleaves.map((wayleave) => (
                <TableRow
                  key={wayleave.id}
                  hover
                  sx={{ '&:hover': { cursor: 'pointer' } }}
                >
                  <TableCell>
                    <strong>{wayleave.wayleave_number}</strong>
                  </TableCell>
                  <TableCell>
                    <Chip
                      label={wayleave.status}
                      sx={{
                        backgroundColor: handleStatusColor(wayleave.status),
                        color: 'white',
                        fontWeight: 'bold'
                      }}
                      size="small"
                    />
                  </TableCell>
                  <TableCell>
                    {new Date(wayleave.to_edd_date).toLocaleDateString()}
                  </TableCell>
                  <TableCell>
                    <Chip
                      label={`${wayleave.current_duration_days} days`}
                      color={
                        wayleave.current_duration_days > 30 ? 'error' :
                        wayleave.current_duration_days > 15 ? 'warning' : 'default'
                      }
                      variant="outlined"
                      size="small"
                    />
                  </TableCell>
                  <TableCell>{wayleave.usp_number || '-'}</TableCell>
                  <TableCell>{wayleave.rcc_number || '-'}</TableCell>
                  <TableCell>{wayleave.msp_number || '-'}</TableCell>
                  <TableCell>
                    {new Date(wayleave.updated_at).toLocaleString()}
                  </TableCell>
                  <TableCell>{wayleave.updated_by_name}</TableCell>
                  <TableCell>
                    <Tooltip title="View Details">
                      <IconButton
                        size="small"
                        onClick={() => navigate(`/wayleaves/${wayleave.id}`)}
                      >
                        <Visibility />
                      </IconButton>
                    </Tooltip>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
        
        <TablePagination
          rowsPerPageOptions={[10, 25, 50, 100]}
          component="div"
          count={total}
          rowsPerPage={rowsPerPage}
          page={page}
          onPageChange={(_, newPage) => setPage(newPage)}
          onRowsPerPageChange={(e) => {
            setRowsPerPage(parseInt(e.target.value, 10));
            setPage(0);
          }}
        />
      </Paper>
    </Container>
  );
};