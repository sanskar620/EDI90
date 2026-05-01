"""
Training Sessions API endpoints.
Handles CRUD operations for training sessions.
"""
from datetime import datetime
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session
from pydantic import BaseModel

from app.database import get_db
from app.models.session import TrainingSession, SessionStatus
from app.models.user import User
from app.api.auth import get_current_user

router = APIRouter(prefix="/sessions", tags=["Sessions"])


# ═══════════════════════════════════════════
# PYDANTIC SCHEMAS
# ═══════════════════════════════════════════

class SessionCreate(BaseModel):
    title: str
    description: Optional[str] = None
    topic: str
    module_code: str
    scheduled_date: datetime
    start_time: datetime
    end_time: datetime
    duration_minutes: int
    venue_name: str
    campus_id: Optional[int] = None
    max_capacity: int = 30
    pre_test_enabled: bool = False
    post_test_enabled: bool = False
    passing_threshold: float = 70.0


class SessionUpdate(BaseModel):
    title: Optional[str] = None
    description: Optional[str] = None
    scheduled_date: Optional[datetime] = None
    start_time: Optional[datetime] = None
    end_time: Optional[datetime] = None
    venue_name: Optional[str] = None
    status: Optional[SessionStatus] = None
    max_capacity: Optional[int] = None


class SessionResponse(BaseModel):
    id: int
    title: str
    description: Optional[str]
    topic: str
    module_code: str
    scheduled_date: datetime
    start_time: datetime
    end_time: datetime
    duration_minutes: int
    venue_name: str
    trainer_id: int
    trainer_name: Optional[str] = None
    status: str
    max_capacity: int
    enrolled_count: int = 0
    is_materials_released: bool
    pre_test_enabled: bool
    post_test_enabled: bool
    passing_threshold: float
    created_at: datetime

    class Config:
        from_attributes = True


# ═══════════════════════════════════════════
# ENDPOINTS
# ═══════════════════════════════════════════

@router.get("", response_model=List[SessionResponse])
async def list_sessions(
    status: Optional[SessionStatus] = None,
    trainer_id: Optional[int] = None,
    topic: Optional[str] = None,
    skip: int = Query(0, ge=0),
    limit: int = Query(50, le=100),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    List training sessions with optional filters.
    - Trainers see only their sessions
    - Trainees see published sessions they can enroll in
    - Supervisors see all sessions
    """
    query = db.query(TrainingSession)
    
    # Role-based filtering
    if current_user.role == "TRAINER":
        query = query.filter(TrainingSession.trainer_id == current_user.id)
    elif current_user.role == "TRAINEE":
        query = query.filter(TrainingSession.status == SessionStatus.PUBLISHED)
    
    # Apply filters
    if status:
        query = query.filter(TrainingSession.status == status)
    if trainer_id:
        query = query.filter(TrainingSession.trainer_id == trainer_id)
    if topic:
        query = query.filter(TrainingSession.topic.ilike(f"%{topic}%"))
    
    sessions = query.offset(skip).limit(limit).all()
    
    # Add trainer name and enrollment count
    result = []
    for session in sessions:
        session_dict = SessionResponse.from_orm(session).dict()
        
        # Get trainer name
        trainer = db.query(User).filter(User.id == session.trainer_id).first()
        session_dict["trainer_name"] = trainer.full_name if trainer else None
        
        # Get enrollment count
        from app.models.session import SessionEnrollment
        enrolled_count = db.query(SessionEnrollment).filter(
            SessionEnrollment.session_id == session.id
        ).count()
        session_dict["enrolled_count"] = enrolled_count
        
        result.append(SessionResponse(**session_dict))
    
    return result


@router.get("/{session_id}", response_model=SessionResponse)
async def get_session(
    session_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Get detailed information about a specific session."""
    session = db.query(TrainingSession).filter(TrainingSession.id == session_id).first()
    
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")
    
    # Check permissions
    if current_user.role == "TRAINER" and session.trainer_id != current_user.id:
        raise HTTPException(status_code=403, detail="Not authorized to view this session")
    
    # Build response
    session_dict = SessionResponse.from_orm(session).dict()
    
    trainer = db.query(User).filter(User.id == session.trainer_id).first()
    session_dict["trainer_name"] = trainer.full_name if trainer else None
    
    from app.models.session import SessionEnrollment
    enrolled_count = db.query(SessionEnrollment).filter(
        SessionEnrollment.session_id == session.id
    ).count()
    session_dict["enrolled_count"] = enrolled_count
    
    return SessionResponse(**session_dict)


@router.post("", response_model=SessionResponse, status_code=201)
async def create_session(
    session_data: SessionCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Create a new training session.
    Only trainers can create sessions.
    """
    if current_user.role != "TRAINER":
        raise HTTPException(status_code=403, detail="Only trainers can create sessions")
    
    # Create session
    new_session = TrainingSession(
        **session_data.dict(),
        trainer_id=current_user.id,
        status=SessionStatus.DRAFT,
        is_materials_released=False,
        created_at=datetime.utcnow(),
        updated_at=datetime.utcnow()
    )
    
    db.add(new_session)
    db.commit()
    db.refresh(new_session)
    
    # Build response
    session_dict = SessionResponse.from_orm(new_session).dict()
    session_dict["trainer_name"] = current_user.full_name
    session_dict["enrolled_count"] = 0
    
    return SessionResponse(**session_dict)


@router.put("/{session_id}", response_model=SessionResponse)
async def update_session(
    session_id: int,
    session_data: SessionUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Update an existing session.
    Only the session's trainer can update it.
    """
    session = db.query(TrainingSession).filter(TrainingSession.id == session_id).first()
    
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")
    
    if current_user.role == "TRAINER" and session.trainer_id != current_user.id:
        raise HTTPException(status_code=403, detail="Not authorized to update this session")
    
    # Update fields
    update_data = session_data.dict(exclude_unset=True)
    for field, value in update_data.items():
        setattr(session, field, value)
    
    session.updated_at = datetime.utcnow()
    
    db.commit()
    db.refresh(session)
    
    # Build response
    session_dict = SessionResponse.from_orm(session).dict()
    trainer = db.query(User).filter(User.id == session.trainer_id).first()
    session_dict["trainer_name"] = trainer.full_name if trainer else None
    
    from app.models.session import SessionEnrollment
    enrolled_count = db.query(SessionEnrollment).filter(
        SessionEnrollment.session_id == session.id
    ).count()
    session_dict["enrolled_count"] = enrolled_count
    
    return SessionResponse(**session_dict)


@router.delete("/{session_id}")
async def delete_session(
    session_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Cancel/delete a session.
    Only the session's trainer or supervisor can delete it.
    """
    session = db.query(TrainingSession).filter(TrainingSession.id == session_id).first()
    
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")
    
    # Permission check
    if current_user.role == "TRAINER" and session.trainer_id != current_user.id:
        raise HTTPException(status_code=403, detail="Not authorized to delete this session")
    
    if current_user.role == "TRAINEE":
        raise HTTPException(status_code=403, detail="Trainees cannot delete sessions")
    
    # Soft delete - mark as cancelled
    session.status = SessionStatus.CANCELLED
    session.updated_at = datetime.utcnow()
    
    db.commit()
    
    return {"success": True, "message": "Session cancelled successfully"}


@router.get("/{session_id}/enrollments")
async def get_session_enrollments(
    session_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Get list of users enrolled in a session."""
    session = db.query(TrainingSession).filter(TrainingSession.id == session_id).first()
    
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")
    
    # Check permissions
    if current_user.role == "TRAINER" and session.trainer_id != current_user.id:
        raise HTTPException(status_code=403, detail="Not authorized to view enrollments")
    
    from app.models.session import SessionEnrollment
    enrollments = db.query(SessionEnrollment).filter(
        SessionEnrollment.session_id == session_id
    ).all()
    
    result = []
    for enrollment in enrollments:
        user = db.query(User).filter(User.id == enrollment.user_id).first()
        if user:
            result.append({
                "enrollment_id": enrollment.id,
                "user_id": user.id,
                "employee_id": user.employee_id,
                "full_name": user.full_name,
                "status": enrollment.status,
                "created_at": enrollment.created_at
            })
    
    return result
