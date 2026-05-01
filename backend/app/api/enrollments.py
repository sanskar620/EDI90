"""
Enrollment API endpoints.
Handles session enrollment, RSVP, and cancellation.
"""
from datetime import datetime
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from pydantic import BaseModel

from app.database import get_db
from app.models.session import TrainingSession, SessionEnrollment, EnrollmentStatus, SessionStatus
from app.models.user import User
from app.api.auth import get_current_user

router = APIRouter(prefix="/enrollments", tags=["Enrollments"])


# ═══════════════════════════════════════════
# PYDANTIC SCHEMAS
# ═══════════════════════════════════════════

class EnrollmentCreate(BaseModel):
    session_id: int


class EnrollmentResponse(BaseModel):
    id: int
    session_id: int
    session_title: str
    session_scheduled_date: datetime
    session_venue: str
    user_id: int
    status: str
    created_at: datetime
    
    class Config:
        from_attributes = True


# ═══════════════════════════════════════════
# ENDPOINTS
# ═══════════════════════════════════════════

@router.get("/my-enrollments", response_model=List[EnrollmentResponse])
async def get_my_enrollments(
    status: Optional[EnrollmentStatus] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Get all enrollments for the current user.
    """
    query = db.query(SessionEnrollment).filter(
        SessionEnrollment.user_id == current_user.id
    )
    
    if status:
        query = query.filter(SessionEnrollment.status == status)
    
    enrollments = query.all()
    
    result = []
    for enrollment in enrollments:
        session = db.query(TrainingSession).filter(
            TrainingSession.id == enrollment.session_id
        ).first()
        
        if session:
            result.append(EnrollmentResponse(
                id=enrollment.id,
                session_id=enrollment.session_id,
                session_title=session.title,
                session_scheduled_date=session.scheduled_date,
                session_venue=session.venue_name,
                user_id=enrollment.user_id,
                status=enrollment.status.value,
                created_at=enrollment.created_at
            ))
    
    return result


@router.post("", response_model=EnrollmentResponse, status_code=201)
async def enroll_in_session(
    enrollment_data: EnrollmentCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """
    Enroll the current user in a training session.
    """
    # Check if session exists and is published
    session = db.query(TrainingSession).filter(
        TrainingSession.id == enrollment_data.session_id
    ).first()
    
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")
    
    if session.status != SessionStatus.PUBLISHED:
        raise HTTPException(status_code=400, detail="Session is not available for enrollment")
    
    # Check if user is already enrolled
    existing = db.query(SessionEnrollment).filter(
        SessionEnrollment.session_id == enrollment_data.session_id,
        SessionEnrollment.user_id == current_user.id
    ).first()
    
    if existing:
        raise HTTPException(status_code=400, detail="Already enrolled in this session")
    
    # Check capacity
    enrolled_count = db.query(SessionEnrollment).filter(
        SessionEnrollment.session_id == enrollment_data.session_id,
        SessionEnrollment.status.in_([EnrollmentStatus.ACCEPTED, EnrollmentStatus.INVITED])
    ).count()
    
    if enrolled_count >= session.max_capacity:
        raise HTTPException(status_code=400, detail="Session is full")
    
    # Create enrollment
    new_enrollment = SessionEnrollment(
        session_id=enrollment_data.session_id,
        user_id=current_user.id,
        status=EnrollmentStatus.ACCEPTED,
        created_at=datetime.utcnow(),
        updated_at=datetime.utcnow()
    )
    
    db.add(new_enrollment)
    db.commit()
    db.refresh(new_enrollment)
    
    return EnrollmentResponse(
        id=new_enrollment.id,
        session_id=session.id,
        session_title=session.title,
        session_scheduled_date=session.scheduled_date,
        session_venue=session.venue_name,
        user_id=current_user.id,
        status=new_enrollment.status.value,
        created_at=new_enrollment.created_at
    )


@router.put("/{enrollment_id}/accept")
async def accept_enrollment(
    enrollment_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Accept a session invitation (RSVP Yes)."""
    enrollment = db.query(SessionEnrollment).filter(
        SessionEnrollment.id == enrollment_id,
        SessionEnrollment.user_id == current_user.id
    ).first()
    
    if not enrollment:
        raise HTTPException(status_code=404, detail="Enrollment not found")
    
    enrollment.status = EnrollmentStatus.ACCEPTED
    enrollment.updated_at = datetime.utcnow()
    
    db.commit()
    
    return {"success": True, "message": "Enrollment accepted"}


@router.put("/{enrollment_id}/decline")
async def decline_enrollment(
    enrollment_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Decline a session invitation (RSVP No)."""
    enrollment = db.query(SessionEnrollment).filter(
        SessionEnrollment.id == enrollment_id,
        SessionEnrollment.user_id == current_user.id
    ).first()
    
    if not enrollment:
        raise HTTPException(status_code=404, detail="Enrollment not found")
    
    enrollment.status = EnrollmentStatus.DECLINED
    enrollment.updated_at = datetime.utcnow()
    
    db.commit()
    
    return {"success": True, "message": "Enrollment declined"}


@router.delete("/{enrollment_id}")
async def cancel_enrollment(
    enrollment_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """Cancel enrollment in a session."""
    enrollment = db.query(SessionEnrollment).filter(
        SessionEnrollment.id == enrollment_id,
        SessionEnrollment.user_id == current_user.id
    ).first()
    
    if not enrollment:
        raise HTTPException(status_code=404, detail="Enrollment not found")
    
    # Don't allow cancellation if already attended
    if enrollment.status == EnrollmentStatus.ATTENDED:
        raise HTTPException(status_code=400, detail="Cannot cancel after attending")
    
    db.delete(enrollment)
    db.commit()
    
    return {"success": True, "message": "Enrollment cancelled"}
