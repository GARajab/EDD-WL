// components/NotificationBell.tsx
import React, { useState, useEffect, useRef } from 'react';
import {
  Badge,
  IconButton,
  Popover,
  List,
  ListItem,
  ListItemText,
  ListItemIcon,
  Typography,
  Box,
  CircularProgress
} from '@mui/material';
import NotificationsIcon from '@mui/icons-material/Notifications';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
  WarningIcon from '@mui/icons-material/Warning';
import InfoIcon from '@mui/icons-material/Info';
import { useNotification } from '../contexts/NotificationContext';

const NotificationBell: React.FC = () => {
  const [anchorEl, setAnchorEl] = useState<null | HTMLElement>(null);
  const { notifications, unreadCount, markAsRead, loading } = useNotification();
  
  const wsRef = useRef<WebSocket | null>(null);
  
  useEffect(() => {
    const token = localStorage.getItem('token');
    wsRef.current = new WebSocket(`ws://localhost:8080/${token}`);
    
    wsRef.current.onmessage = (event) => {
      const data = JSON.parse(event.data);
      if (data.type === 'notification') {
        toast.info(data.data.message, {
          position: "top-right",
          autoClose: 5000,
          hideProgressBar: false,
          closeOnClick: true,
          pauseOnHover: true,
          draggable: true
        });
      }
    };
    
    return () => {
      wsRef.current?.close();
    };
  }, []);
  
  const handleClick = (event: React.MouseEvent<HTMLElement>) => {
    setAnchorEl(event.currentTarget);
  };
  
  const handleClose = () => {
    setAnchorEl(null);
  };
  
  const getIcon = (type: string) => {
    switch (type) {
      case 'warning': return <WarningIcon color="warning" />;
      case 'success': return <CheckCircleIcon color="success" />;
      default: return <InfoIcon color="info" />;
    }
  };
  
  const open = Boolean(anchorEl);
  const id = open ? 'notification-popover' : undefined;
  
  return (
    <>
      <IconButton
        color="inherit"
        onClick={handleClick}
        disabled={loading}
      >
        <Badge badgeContent={unreadCount} color="error">
          {loading ? <CircularProgress size={24} /> : <NotificationsIcon />}
        </Badge>
      </IconButton>
      
      <Popover
        id={id}
        open={open}
        anchorEl={anchorEl}
        onClose={handleClose}
        anchorOrigin={{
          vertical: 'bottom',
          horizontal: 'right',
        }}
        transformOrigin={{
          vertical: 'top',
          horizontal: 'right',
        }}
      >
        <Box sx={{ width: 360, maxHeight: 400, overflow: 'auto' }}>
          <Typography variant="h6" sx={{ p: 2, borderBottom: 1, borderColor: 'divider' }}>
            Notifications
          </Typography>
          
          {notifications.length === 0 ? (
            <Typography sx={{ p: 2, textAlign: 'center' }}>
              No notifications
            </Typography>
          ) : (
            <List>
              {notifications.slice(0, 10).map((notification) => (
                <ListItem
                  key={notification.id}
                  button
                  onClick={() => {
                    markAsRead(notification.id);
                    if (notification.related_record_id) {
                      window.location.href = `/wayleaves/${notification.related_record_id}`;
                    }
                  }}
                  sx={{
                    backgroundColor: notification.is_read ? 'transparent' : 'action.hover',
                    borderBottom: 1,
                    borderColor: 'divider'
                  }}
                >
                  <ListItemIcon>
                    {getIcon(notification.type)}
                  </ListItemIcon>
                  <ListItemText
                    primary={notification.title}
                    secondary={
                      <>
                        <Typography component="span" variant="body2" color="text.primary">
                          {notification.message}
                        </Typography>
                        <br />
                        <Typography variant="caption" color="text.secondary">
                          {new Date(notification.created_at).toLocaleString()}
                        </Typography>
                      </>
                    }
                  />
                </ListItem>
              ))}
            </List>
          )}
        </Box>
      </Popover>
    </>
  );
};