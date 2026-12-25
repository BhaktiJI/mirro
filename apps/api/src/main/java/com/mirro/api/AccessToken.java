package com.mirro.api;

import jakarta.persistence.Entity;
import jakarta.persistence.Id;

@Entity
public class AccessToken {
    @Id
    public String token;
    public String boardId;
    public String userId;
    public String role;
}