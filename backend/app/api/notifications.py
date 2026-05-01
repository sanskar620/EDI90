"""
Notifications API endpoints.
Handles push notifications via Firebase Cloud Messaging.
"""
from datetime import datetime
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from pydantic import BaseModel
from firebase_admin import messaging

from app.database import get_db
from app.models.notification import Notification, NotificationType
from app.models.user import User
from app.api.auth import get_current_user

router = APIRouter(prefix="/notifications", tags=["Notifications"])


# ═══════════════════════════════════════════
# PYDANTIC SCHEMAS
# ═══════════════════════════════════════════

class NotificationCreate(BaseModel):
    user_ids: List[int]
    notification_type: NotificationType
    title: str
    message: str
    data: Optional[dict] = None


class NotificationResponse(BaseModel):
    id: int
    user_id: int
    notification_type: str
    title: str
    message: str
    is_read: bool
    created_at: datetime
    
    class Config:
        from_attributes = True


# ═══════════════════════════════════════════
# HELPER FUNCTIONS
# ═══════════════════════════════════════════

def send_fcm_notification(fcm_token: str, title: str, body: str, data: dict = None):
    """Send push notification via Firebase Cloud Messaging."""
    try:
        message = messaging.Message(
            notification=messaging.Notification(
                title=title,
                body=body
            ),
            data=data or {},
            token=fcm_token
        )
        
        response = messaging.send(message)
        return response
    except Exception as e:
        print(f"FCM Error: {str(e)}")
        return None


# ═══════════════════════════════════════════
# ENDPOINTS
# ═══════════════════════════════════════════

@router.get("/my-notifications", response_model=List[NotificationResponse])
async def get_my_notifications(
    unread_only: bool = False,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Get notifications for current user."""
    query = db.query(Notification).filter(Notification.user_id == current_user.id)
    
    if unread_only:
        query = query.filter(Notification.is_read == False)
    
    notifications = query.order_by(Notification.created_at.desc()).all()
    
    return [NotificationResponse.from_orm(n) for n in notifications]


@router.post("/send", status_code=201)
async def send_notification(
    notification_data: NotificationCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Send notifications to multiple users.
    Trainers and supervisors only.
    """
    if current_user.role not in ["TRAINER", "SUPERVISOR", "ADMIN"]:
        raise HTTPException(status_code=403, detail="Not authorized")
    
    sent_count = 0
    failed_count = 0
    
    for user_id in notification_data.user_ids:
        user = db.query(User).filter(User.id == user_id).first()
        
        if not user:
            failed_count += 1
            continue
        
        # Create notification record
        notification = Notification(
            user_id=user_id,
            notification_type=notification_data.notification_type,
            title=notification_data.title,
            message=notification_data.message,
            is_read=False,
            created_at=datetime.utcnow()
        )
        
        db.add(notification)
        
        # Send FCM push notification if user has FCM token
        if hasattr(user, 'fcm_token') and user.fcm_token:
            send_fcm_notification(
                user.fcm_token,
                notification_data.title,
                notification_data.message,
                notification_data.data
            )
        
        sent_count += 1
    
    db.commit()
    
    return {
        "success": True,
        "sent": sent_count,
        "failed": failed_count,
        "message": f"Notifications sent to {sent_count} users"
    }


@router.put("/{notification_id}/read")
async def mark_as_read(
    notification_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Mark notification as read."""
    notification = db.query(Notification).filter(
        Notification.id == notification_id,
        Notification.user_id == current_user.id
    ).first()
    
    if not notification:
        raise HTTPException(status_code=404, detail="Notification not found")
    
    notification.is_read = True
    db.commit()
    
    return {"success": True, "message": "Notification marked as read"}


@router.put("/read-all")
async def mark_all_as_read(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Mark all notifications as read."""
    db.query(Notification).filter(
        Notification.user_id == current_user.id,
        Notification.is_read == False
    ).update({"is_read": True})
    
    db.commit()
    
    return {"success": True, "message": "All notifications marked as read"}
